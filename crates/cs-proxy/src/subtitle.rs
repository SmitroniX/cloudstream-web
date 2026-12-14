use encoding_rs::{UTF_16BE, UTF_16LE, WINDOWS_1252};

/// Decode raw subtitle bytes (UTF-8, UTF-16 LE/BE, or Windows-1252) and convert
/// `.srt`, `.ass`/`.ssa`, or `.vtt` subtitles to normalized WebVTT.
pub fn to_webvtt(bytes: &[u8]) -> String {
    let decoded = decode_subtitle_bytes(bytes);
    let normalized = decoded.replace("\r\n", "\n").replace('\r', "\n");
    let trimmed = normalized.trim_start_matches('\u{feff}').trim_start();

    if trimmed.starts_with("WEBVTT") {
        return trimmed.to_string();
    }

    if is_ass_or_ssa(trimmed) {
        return convert_ass_to_vtt(trimmed);
    }

    convert_srt_to_vtt(trimmed)
}

fn decode_subtitle_bytes(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        let slice = &bytes[3..];
        if let Ok(s) = std::str::from_utf8(slice) {
            return s.to_string();
        }
        let (cow, _, _) = WINDOWS_1252.decode(slice);
        return cow.into_owned();
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let (cow, _, _) = UTF_16LE.decode(&bytes[2..]);
        return cow.into_owned();
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let (cow, _, _) = UTF_16BE.decode(&bytes[2..]);
        return cow.into_owned();
    }

    if let Ok(s) = std::str::from_utf8(bytes) {
        return s.to_string();
    }

    let (cow, _, _) = WINDOWS_1252.decode(bytes);
    cow.into_owned()
}

fn is_ass_or_ssa(text: &str) -> bool {
    text.lines().take(40).any(|l| {
        let t = l.trim();
        t.eq_ignore_ascii_case("[Script Info]")
            || t.eq_ignore_ascii_case("[Events]")
            || t.starts_with("Dialogue:")
    })
}

fn convert_srt_to_vtt(text: &str) -> String {
    let mut out = String::from("WEBVTT\n\n");
    let lines: Vec<&str> = text.lines().collect();
    let mut i = 0;

    while i < lines.len() {
        let trimmed = lines[i].trim();

        // Strip numeric cue index if followed by an SRT timestamp line
        if !trimmed.is_empty()
            && trimmed.chars().all(|c| c.is_ascii_digit())
            && i + 1 < lines.len()
            && lines[i + 1].contains("-->")
        {
            i += 1;
            continue;
        }

        if trimmed.contains("-->") {
            out.push_str(&convert_srt_timestamp_line(trimmed));
            out.push('\n');
        } else {
            out.push_str(lines[i]);
            out.push('\n');
        }
        i += 1;
    }

    out
}

fn convert_srt_timestamp_line(line: &str) -> String {
    let Some((left, right)) = line.split_once("-->") else {
        return line.to_string();
    };
    let start = normalize_srt_ts(left.trim());
    let right_trimmed = right.trim();
    // Preserve optional cue settings after end timestamp (e.g., "00:00:04,000 align:start")
    let (end_ts, rest) = match right_trimmed.find(char::is_whitespace) {
        Some(idx) => (&right_trimmed[..idx], Some(&right_trimmed[idx..])),
        None => (right_trimmed, None),
    };
    let end = normalize_srt_ts(end_ts);
    match rest {
        Some(extra) => format!("{start} --> {end}{extra}"),
        None => format!("{start} --> {end}"),
    }
}

fn normalize_srt_ts(ts: &str) -> String {
    ts.replace(',', ".")
}

fn convert_ass_to_vtt(text: &str) -> String {
    let mut out = String::from("WEBVTT\n\n");
    let mut in_events = false;
    let mut start_idx: usize = 1;
    let mut end_idx: usize = 2;
    let mut text_idx: usize = 9;
    let mut col_count: usize = 10;

    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line.starts_with('[') && line.ends_with(']') {
            in_events = line.eq_ignore_ascii_case("[Events]");
            continue;
        }
        if !in_events && !line.starts_with("Dialogue:") {
            continue;
        }

        if let Some(fmt) = line.strip_prefix("Format:") {
            let cols: Vec<String> = fmt.split(',').map(|s| s.trim().to_ascii_lowercase()).collect();
            col_count = cols.len().max(1);
            if let Some(pos) = cols.iter().position(|c| c == "start") {
                start_idx = pos;
            }
            if let Some(pos) = cols.iter().position(|c| c == "end") {
                end_idx = pos;
            }
            if let Some(pos) = cols.iter().position(|c| c == "text") {
                text_idx = pos;
            }
            continue;
        }

        if let Some(body) = line.strip_prefix("Dialogue:") {
            let fields: Vec<&str> = body.trim_start().splitn(col_count, ',').collect();
            if fields.len() <= start_idx || fields.len() <= end_idx || fields.len() <= text_idx {
                continue;
            }
            let start = ass_time_to_vtt(fields[start_idx].trim());
            let end = ass_time_to_vtt(fields[end_idx].trim());
            let cleaned_text = clean_ass_text(fields[text_idx]);
            if cleaned_text.is_empty() {
                continue;
            }
            out.push_str(&format!("{start} --> {end}\n{cleaned_text}\n\n"));
        }
    }

    out
}

fn ass_time_to_vtt(ts: &str) -> String {
    // ASS format: H:MM:SS.cc (or HH:MM:SS.cc)
    let (hms, frac) = match ts.split_once('.') {
        Some((l, r)) => (l, r),
        None => (ts, "00"),
    };
    let parts: Vec<&str> = hms.split(':').collect();
    let (h, m, s) = if parts.len() == 3 {
        (
            parts[0].parse::<u32>().unwrap_or(0),
            parts[1].parse::<u32>().unwrap_or(0),
            parts[2].parse::<u32>().unwrap_or(0),
        )
    } else {
        (0, 0, 0)
    };
    let millis = match frac.len() {
        0 => 0,
        1 => frac.parse::<u32>().unwrap_or(0) * 100,
        2 => frac.parse::<u32>().unwrap_or(0) * 10,
        _ => frac[..3].parse::<u32>().unwrap_or(0),
    };
    format!("{h:02}:{m:02}:{s:02}.{millis:03}")
}

fn clean_ass_text(raw: &str) -> String {
    let mut stripped = String::with_capacity(raw.len());
    let mut in_brace = false;
    for ch in raw.chars() {
        if ch == '{' {
            in_brace = true;
            continue;
        }
        if ch == '}' {
            in_brace = false;
            continue;
        }
        if !in_brace {
            stripped.push(ch);
        }
    }
    stripped
        .replace("\\N", "\n")
        .replace("\\n", "\n")
        .replace("\\h", " ")
        .trim()
        .to_string()
}
