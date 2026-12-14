use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

use cs_core::db::Database;
use cs_core::models::{DetectedPlayer, WatchProgress};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::task::JoinHandle;
use tracing::{debug, info, warn};
use uuid::Uuid;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Detects installed external media players (`mpv`, `vlc`, `ffplay`) on Windows and Linux.
pub fn detect_external_players() -> Vec<DetectedPlayer> {
    let specs = [
        ("mpv", "mpv", &["--version"][..]),
        ("vlc", "VLC Media Player", &["--version"][..]),
        ("ffplay", "FFplay", &["-version"][..]),
    ];

    let mut found = Vec::new();
    for (id, name, probe_args) in specs {
        if let Some(path) = find_player_executable(id) {
            if verify_player_binary(&path, probe_args) {
                found.push(DetectedPlayer {
                    id: id.to_string(),
                    name: name.to_string(),
                    path: path.to_string_lossy().into_owned(),
                });
            }
        }
    }
    found
}

/// Launches an external player with stream headers, referer, subtitle, and start position.
/// When launching `mpv` with a `WatchProgress` context, returns an async IPC polling task handle
/// that updates SQLite `WatchProgress` every few seconds until `mpv` exits.
#[allow(clippy::too_many_arguments)]
pub fn launch_external_player(
    db: Arc<Database>,
    player_id: &str,
    custom_player_path: Option<&str>,
    url: &str,
    referer: Option<&str>,
    headers: Option<&HashMap<String, String>>,
    subtitle_url: Option<&str>,
    title: Option<&str>,
    start_secs: Option<f64>,
    progress_context: Option<WatchProgress>,
) -> anyhow::Result<Option<JoinHandle<()>>> {
    let resolved_path = resolve_player_path(player_id, custom_player_path)?;
    let kind = infer_player_kind(player_id, &resolved_path);

    let mut merged_headers: HashMap<String, String> = headers.cloned().unwrap_or_default();
    let user_agent = merged_headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("user-agent"))
        .map(|(_, v)| v.clone());

    let mut cmd = Command::new(&resolved_path);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut mpv_ipc_path: Option<String> = None;

    match kind {
        "mpv" => {
            if let Some(ref_url) = referer.filter(|s| !s.is_empty()) {
                cmd.arg(format!("--referrer={ref_url}"));
            }
            if let Some(ua) = user_agent.as_deref().filter(|s| !s.is_empty()) {
                cmd.arg(format!("--user-agent={ua}"));
            }
            let header_fields: Vec<String> = merged_headers
                .iter()
                .filter(|(k, _)| {
                    !k.eq_ignore_ascii_case("user-agent") && !k.eq_ignore_ascii_case("referer")
                })
                .map(|(k, v)| format!("{k}: {v}"))
                .collect();
            if !header_fields.is_empty() {
                cmd.arg(format!("--http-header-fields={}", header_fields.join(",")));
            }
            if let Some(sub) = subtitle_url.filter(|s| !s.is_empty()) {
                cmd.arg(format!("--sub-file={sub}"));
            }
            if let Some(start) = start_secs.filter(|s| *s > 1.0) {
                cmd.arg(format!("--start={start:.1}"));
            }
            if let Some(t) = title.filter(|s| !s.is_empty()) {
                cmd.arg(format!("--force-media-title={t}"));
            }
            if progress_context.is_some() {
                let ipc = make_mpv_ipc_endpoint();
                cmd.arg(format!("--input-ipc-server={ipc}"));
                mpv_ipc_path = Some(ipc);
            }
            cmd.arg(url);
        }
        "vlc" => {
            if let Some(ref_url) = referer.filter(|s| !s.is_empty()) {
                cmd.arg(format!("--http-referrer={ref_url}"));
            }
            if let Some(ua) = user_agent.as_deref().filter(|s| !s.is_empty()) {
                cmd.arg(format!("--http-user-agent={ua}"));
            }
            if let Some(sub) = subtitle_url.filter(|s| !s.is_empty()) {
                cmd.arg(format!("--sub-file={sub}"));
            }
            if let Some(start) = start_secs.filter(|s| *s > 1.0) {
                cmd.arg(format!("--start-time={}", start.round() as u64));
            }
            if let Some(t) = title.filter(|s| !s.is_empty()) {
                cmd.arg(format!("--meta-title={t}"));
            }
            cmd.arg(url);
        }
        "ffplay" => {
            if let Some(ref_url) = referer.filter(|s| !s.is_empty()) {
                merged_headers
                    .entry("Referer".to_string())
                    .or_insert_with(|| ref_url.to_string());
            }
            if let Some(ua) = user_agent.as_deref().filter(|s| !s.is_empty()) {
                cmd.args(["-user_agent", ua]);
            }
            let header_lines: Vec<String> = merged_headers
                .iter()
                .filter(|(k, _)| !k.eq_ignore_ascii_case("user-agent"))
                .map(|(k, v)| format!("{k}: {v}\r\n"))
                .collect();
            if !header_lines.is_empty() {
                cmd.args(["-headers", &header_lines.concat()]);
            }
            if let Some(start) = start_secs.filter(|s| *s > 1.0) {
                cmd.args(["-ss", &format!("{start:.1}")]);
            }
            if let Some(t) = title.filter(|s| !s.is_empty()) {
                cmd.args(["-window_title", t]);
            }
            cmd.arg(url);
        }
        _ => {
            cmd.arg(url);
        }
    }

    info!("Launching external player '{kind}' at {}", resolved_path.display());
    let mut child = cmd.spawn().map_err(|e| {
        anyhow::anyhow!(
            "Failed to launch player '{}' ({}): {e}",
            kind,
            resolved_path.display()
        )
    })?;

    // Reap child in a background thread so we don't leave zombie processes on Linux.
    std::thread::spawn(move || {
        let _ = child.wait();
    });

    if let (Some(ipc_path), Some(ctx)) = (mpv_ipc_path, progress_context) {
        let handle = tokio::spawn(poll_mpv_ipc_progress(db, ipc_path, ctx));
        return Ok(Some(handle));
    }

    Ok(None)
}

fn resolve_player_path(player_id: &str, custom_player_path: Option<&str>) -> anyhow::Result<PathBuf> {
    if player_id == "custom" {
        let custom = custom_player_path
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| anyhow::anyhow!("Custom player path is not configured in Settings"))?;
        let path = PathBuf::from(custom);
        if path.is_file() {
            return Ok(path);
        }
        if let Some(on_path) = find_in_path(custom) {
            return Ok(on_path);
        }
        anyhow::bail!("Configured custom player not found: {custom}");
    }

    if let Some(found) = find_player_executable(player_id) {
        return Ok(found);
    }

    let direct = PathBuf::from(player_id);
    if direct.is_file() {
        return Ok(direct);
    }

    anyhow::bail!("External player '{player_id}' was not found on this system")
}

fn infer_player_kind<'a>(player_id: &'a str, path: &Path) -> &'a str {
    let lower_id = player_id.to_ascii_lowercase();
    if lower_id == "mpv" || lower_id == "vlc" || lower_id == "ffplay" {
        return match lower_id.as_str() {
            "mpv" => "mpv",
            "vlc" => "vlc",
            _ => "ffplay",
        };
    }

    let file_name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if file_name.contains("mpv") {
        "mpv"
    } else if file_name.contains("vlc") {
        "vlc"
    } else if file_name.contains("ffplay") {
        "ffplay"
    } else {
        "custom"
    }
}

fn find_player_executable(id: &str) -> Option<PathBuf> {
    let mut candidates = Vec::new();

    if let Some(p) = find_in_path(id) {
        candidates.push(p);
    }

    #[cfg(windows)]
    {
        let program_files = std::env::var_os("ProgramFiles").map(PathBuf::from);
        let program_files_x86 = std::env::var_os("ProgramFiles(x86)").map(PathBuf::from);
        let local_app_data = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
        let user_profile = std::env::var_os("USERPROFILE").map(PathBuf::from);

        match id {
            "mpv" => {
                for base in [&program_files, &program_files_x86].into_iter().flatten() {
                    candidates.push(base.join("mpv").join("mpv.exe"));
                    candidates.push(base.join("mpv.net").join("mpv.exe"));
                }
                if let Some(local) = &local_app_data {
                    candidates.push(local.join("Programs").join("mpv").join("mpv.exe"));
                    candidates.push(local.join("Microsoft").join("WinGet").join("Links").join("mpv.exe"));
                }
                if let Some(home) = &user_profile {
                    candidates.push(home.join("scoop").join("shims").join("mpv.exe"));
                    candidates.push(home.join("scoop").join("apps").join("mpv").join("current").join("mpv.exe"));
                }
                candidates.push(PathBuf::from(r"C:\ProgramData\chocolatey\bin\mpv.exe"));
            }
            "vlc" => {
                for base in [&program_files, &program_files_x86].into_iter().flatten() {
                    candidates.push(base.join("VideoLAN").join("VLC").join("vlc.exe"));
                }
                if let Some(local) = &local_app_data {
                    candidates.push(local.join("Programs").join("VideoLAN").join("VLC").join("vlc.exe"));
                }
                if let Some(home) = &user_profile {
                    candidates.push(home.join("scoop").join("shims").join("vlc.exe"));
                    candidates.push(home.join("scoop").join("apps").join("vlc").join("current").join("vlc.exe"));
                }
            }
            "ffplay" => {
                for base in [&program_files, &program_files_x86].into_iter().flatten() {
                    candidates.push(base.join("ffmpeg").join("bin").join("ffplay.exe"));
                }
                if let Some(local) = &local_app_data {
                    candidates.push(local.join("Microsoft").join("WinGet").join("Links").join("ffplay.exe"));
                }
                if let Some(home) = &user_profile {
                    candidates.push(home.join("scoop").join("shims").join("ffplay.exe"));
                    candidates.push(home.join("scoop").join("apps").join("ffmpeg").join("current").join("bin").join("ffplay.exe"));
                }
                candidates.push(PathBuf::from(r"C:\ProgramData\chocolatey\bin\ffplay.exe"));
            }
            _ => {}
        }
    }

    #[cfg(not(windows))]
    {
        candidates.push(PathBuf::from("/usr/bin").join(id));
        candidates.push(PathBuf::from("/usr/local/bin").join(id));
        candidates.push(PathBuf::from("/snap/bin").join(id));

        let flatpak_ids: &[&str] = match id {
            "mpv" => &["io.mpv.Mpv"],
            "vlc" => &["org.videolan.VLC"],
            _ => &[],
        };

        for app_id in flatpak_ids {
            candidates.push(PathBuf::from("/var/lib/flatpak/exports/bin").join(app_id));
            if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
                candidates.push(
                    home.join(".local")
                        .join("share")
                        .join("flatpak")
                        .join("exports")
                        .join("bin")
                        .join(app_id),
                );
            }
        }
    }

    candidates.into_iter().find(|p| p.is_file())
}

fn find_in_path(binary: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        #[cfg(windows)]
        {
            let direct = dir.join(binary);
            if direct.is_file() {
                return Some(direct);
            }
            let exe = dir.join(format!("{binary}.exe"));
            if exe.is_file() {
                return Some(exe);
            }
        }
        #[cfg(not(windows))]
        {
            let direct = dir.join(binary);
            if direct.is_file() {
                return Some(direct);
            }
        }
    }
    None
}

fn verify_player_binary(path: &Path, probe_args: &[&str]) -> bool {
    let mut cmd = Command::new(path);
    cmd.args(probe_args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    // Flatpak wrappers or GUI players should still return cleanly for --version,
    // or at minimum spawn successfully.
    cmd.status().map(|s| s.success()).unwrap_or(false)
}

fn make_mpv_ipc_endpoint() -> String {
    let id = Uuid::new_v4().simple().to_string();
    #[cfg(windows)]
    {
        format!(r"\\.\pipe\cloudstream-mpv-{id}")
    }
    #[cfg(not(windows))]
    {
        format!("/tmp/cloudstream-mpv-{id}.sock")
    }
}

async fn poll_mpv_ipc_progress(db: Arc<Database>, ipc_path: String, mut progress: WatchProgress) {
    // Wait up to 10 seconds for mpv to create its IPC socket/pipe.
    let mut connected_attempts = 0;
    let stream = loop {
        connected_attempts += 1;
        match connect_mpv_ipc(&ipc_path).await {
            Ok(s) => break s,
            Err(err) => {
                if connected_attempts >= 20 {
                    debug!("mpv IPC connection closed/timed out ({ipc_path}): {err}");
                    return;
                }
                tokio::time::sleep(Duration::from_millis(500)).await;
            }
        }
    };

    let (reader, mut writer) = tokio::io::split(stream);
    let mut lines = BufReader::new(reader).lines();
    let mut last_saved_pos = progress.position_secs;

    loop {
        let pos = query_mpv_number(&mut writer, &mut lines, "time-pos", 1).await;
        let dur = query_mpv_number(&mut writer, &mut lines, "duration", 2).await;

        let Some(position_secs) = pos else {
            // Either EOF or mpv exited
            break;
        };

        if let Some(duration_secs) = dur.filter(|d| *d > 0.0) {
            progress.duration_secs = duration_secs;
        }
        progress.position_secs = position_secs;
        progress.updated_at = chrono::Utc::now().timestamp();

        if (position_secs - last_saved_pos).abs() >= 2.0 {
            if let Err(err) = db.upsert_watch_progress(&progress) {
                warn!("Failed to persist mpv watch progress: {err}");
            } else {
                last_saved_pos = position_secs;
            }
        }

        tokio::time::sleep(Duration::from_secs(3)).await;
    }

    #[cfg(not(windows))]
    {
        let _ = std::fs::remove_file(&ipc_path);
    }
}

#[cfg(windows)]
async fn connect_mpv_ipc(
    ipc_path: &str,
) -> std::io::Result<tokio::net::windows::named_pipe::NamedPipeClient> {
    tokio::net::windows::named_pipe::ClientOptions::new().open(ipc_path)
}

#[cfg(not(windows))]
async fn connect_mpv_ipc(ipc_path: &str) -> std::io::Result<tokio::net::UnixStream> {
    tokio::net::UnixStream::connect(ipc_path).await
}

async fn query_mpv_number<W, R>(
    writer: &mut W,
    lines: &mut tokio::io::Lines<BufReader<R>>,
    property: &str,
    req_id: u64,
) -> Option<f64>
where
    W: AsyncWriteExt + Unpin,
    R: tokio::io::AsyncRead + Unpin,
{
    let payload = format!("{{\"command\":[\"get_property\",\"{property}\"],\"request_id\":{req_id}}}\n");
    if writer.write_all(payload.as_bytes()).await.is_err() {
        return None;
    }
    if writer.flush().await.is_err() {
        return None;
    }

    // Read lines until we find our matching request_id (skipping asynchronous mpv events).
    let deadline = tokio::time::Instant::now() + Duration::from_secs(2);
    loop {
        let next = tokio::time::timeout_at(deadline, lines.next_line()).await;
        match next {
            Ok(Ok(Some(line))) => {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&line) {
                    if val.get("request_id").and_then(|v| v.as_u64()) == Some(req_id) {
                        return val.get("data").and_then(|d| d.as_f64());
                    }
                }
            }
            _ => return None,
        }
    }
}
