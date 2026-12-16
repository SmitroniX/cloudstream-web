use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use url::Url;

pub(crate) fn encode_url_b64(url: &str) -> String {
    URL_SAFE_NO_PAD.encode(url.as_bytes())
}

pub(crate) fn decode_url_b64(encoded: &str) -> Option<String> {
    let bytes = URL_SAFE_NO_PAD.decode(encoded.as_bytes()).ok()?;
    String::from_utf8(bytes).ok()
}

/// Rewrite an HLS M3U8 playlist so all segments, nested playlists, keys, init maps,
/// and media/iframe URIs route through the local proxy server.
pub fn rewrite_m3u8(content: &str, base_url: &Url, proxy_base: &str, session_id: &str) -> String {
    let proxy_base = proxy_base.trim_end_matches('/');
    let mut out = String::with_capacity(content.len() + 512);
    let mut next_is_variant_playlist = false;

    for raw_line in content.lines() {
        let line = raw_line.trim_end_matches('\r');
        let trimmed = line.trim();

        if trimmed.is_empty() {
            out.push_str(line);
            out.push('\n');
            continue;
        }

        if trimmed.starts_with('#') {
            if trimmed.starts_with("#EXT-X-STREAM-INF") {
                next_is_variant_playlist = true;
                out.push_str(line);
                out.push('\n');
            } else if trimmed.starts_with("#EXT-X-KEY") || trimmed.starts_with("#EXT-X-MAP") {
                let rewritten = rewrite_uri_attribute(trimmed, base_url, |resolved| {
                    format!(
                        "{proxy_base}/stream/{session_id}/segment?u={}",
                        encode_url_b64(resolved.as_str())
                    )
                });
                out.push_str(&rewritten);
                out.push('\n');
            } else if trimmed.starts_with("#EXT-X-MEDIA")
                || trimmed.starts_with("#EXT-X-I-FRAME-STREAM-INF")
            {
                let rewritten = rewrite_uri_attribute(trimmed, base_url, |resolved| {
                    format!(
                        "{proxy_base}/stream/{session_id}/playlist?u={}",
                        encode_url_b64(resolved.as_str())
                    )
                });
                out.push_str(&rewritten);
                out.push('\n');
            } else {
                out.push_str(line);
                out.push('\n');
            }
            continue;
        }

        // Non-comment URI line
        let resolved = match base_url.join(trimmed) {
            Ok(u) => u,
            Err(_) => {
                next_is_variant_playlist = false;
                out.push_str(line);
                out.push('\n');
                continue;
            }
        };

        let is_playlist =
            next_is_variant_playlist || resolved.path().to_ascii_lowercase().ends_with(".m3u8");
        next_is_variant_playlist = false;

        let endpoint = if is_playlist { "playlist" } else { "segment" };
        out.push_str(&format!(
            "{proxy_base}/stream/{session_id}/{endpoint}?u={}\n",
            encode_url_b64(resolved.as_str())
        ));
    }

    if !content.ends_with('\n') && out.ends_with('\n') {
        out.pop();
    }
    out
}

/// Extracts ordered, resolved non-playlist media segment URLs from an M3U8 media playlist
/// so the local proxy can prefetch upcoming segments concurrently.
pub fn extract_media_segment_urls(content: &str, base_url: &Url) -> Vec<String> {
    let mut urls = Vec::new();
    let mut next_is_variant_playlist = false;

    for raw_line in content.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.starts_with('#') {
            if trimmed.starts_with("#EXT-X-STREAM-INF") {
                next_is_variant_playlist = true;
            }
            continue;
        }

        let is_variant = next_is_variant_playlist;
        next_is_variant_playlist = false;
        if is_variant {
            continue;
        }

        if let Ok(resolved) = base_url.join(trimmed) {
            if !resolved.path().to_ascii_lowercase().ends_with(".m3u8") {
                urls.push(resolved.to_string());
            }
        }
    }

    urls
}

fn rewrite_uri_attribute<F>(line: &str, base_url: &Url, make_proxy_url: F) -> String
where
    F: Fn(&Url) -> String,
{
    let Some(uri_key_idx) = line.find("URI=\"") else {
        return line.to_string();
    };
    let value_start = uri_key_idx + 5;
    let rest = &line[value_start..];
    let Some(rel_end) = rest.find('"') else {
        return line.to_string();
    };
    let orig_uri = &rest[..rel_end];
    if orig_uri.trim().is_empty() {
        return line.to_string();
    }

    let Ok(resolved) = base_url.join(orig_uri) else {
        return line.to_string();
    };
    let proxied = make_proxy_url(&resolved);

    let mut result = String::with_capacity(line.len() + proxied.len());
    result.push_str(&line[..value_start]);
    result.push_str(&proxied);
    result.push_str(&rest[rel_end..]);
    result
}
