use crate::db::Database;
use crate::models::DownloadTask;
use crate::repo::sanitize_filename;
use anyhow::{anyhow, Context, Result};
use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, REFERER};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tokio::fs::File;
use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;
use url::Url;
use uuid::Uuid;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub struct DownloadManager {
    db: Arc<Database>,
    client: reqwest::Client,
    active: Arc<Mutex<HashMap<String, CancellationToken>>>,
}

impl DownloadManager {
    pub fn new(db: Arc<Database>, client: reqwest::Client) -> Self {
        Self {
            db,
            client,
            active: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn list_active(&self) -> Result<Vec<DownloadTask>> {
        let active_ids: Vec<String> = {
            let guard = self
                .active
                .lock()
                .map_err(|e| anyhow!("DownloadManager lock poisoned: {e}"))?;
            guard.keys().cloned().collect()
        };
        let all = self.db.list_downloads()?;
        Ok(all
            .into_iter()
            .filter(|t| active_ids.contains(&t.id))
            .collect())
    }

    pub fn cancel_download(&self, id: &str) -> Result<()> {
        let token = {
            let guard = self
                .active
                .lock()
                .map_err(|e| anyhow!("DownloadManager lock poisoned: {e}"))?;
            guard.get(id).cloned()
        };
        if let Some(t) = token {
            t.cancel();
        }
        // Also update DB status if task exists and is still queued/downloading
        let tasks = self.db.list_downloads()?;
        if let Some(mut task) = tasks.into_iter().find(|t| t.id == id) {
            if task.status == "queued" || task.status == "downloading" {
                task.status = "cancelled".to_string();
                self.db.upsert_download(&task)?;
            }
        }
        Ok(())
    }

    pub async fn start_download(
        &self,
        title: String,
        episode_name: Option<String>,
        url: String,
        output_dir: &Path,
        headers: Option<HashMap<String, String>>,
        referer: Option<String>,
    ) -> Result<DownloadTask> {
        tokio::fs::create_dir_all(output_dir).await.with_context(|| {
            format!(
                "Failed to create downloads directory: {}",
                output_dir.display()
            )
        })?;

        let is_hls = is_hls_url(&url);
        let ext = if is_hls {
            if is_ffmpeg_available().await {
                "mp4"
            } else {
                "ts"
            }
        } else {
            guess_extension(&url).unwrap_or("mp4")
        };

        let base_name = match &episode_name {
            Some(ep) if !ep.trim().is_empty() => {
                format!("{} - {}", sanitize_filename(&title), sanitize_filename(ep))
            }
            _ => sanitize_filename(&title),
        };
        let output_path = unique_output_path(output_dir, &base_name, ext);

        let task = DownloadTask {
            id: Uuid::new_v4().to_string(),
            title,
            episode_name,
            url: url.clone(),
            output_path: output_path.to_string_lossy().to_string(),
            status: "queued".to_string(),
            bytes_downloaded: 0,
            total_bytes: None,
            percent: 0.0,
            error: None,
            created_at: chrono::Utc::now().timestamp(),
        };

        self.db.upsert_download(&task)?;

        let cancel_token = CancellationToken::new();
        {
            let mut guard = self
                .active
                .lock()
                .map_err(|e| anyhow!("DownloadManager lock poisoned: {e}"))?;
            guard.insert(task.id.clone(), cancel_token.clone());
        }

        let db = Arc::clone(&self.db);
        let client = self.client.clone();
        let active = Arc::clone(&self.active);
        let mut bg_task = task.clone();
        let headers_map = headers.unwrap_or_default();

        tokio::spawn(async move {
            bg_task.status = "downloading".to_string();
            let _ = db.upsert_download(&bg_task);

            let res = if is_hls {
                download_hls(&client, &db, &mut bg_task, &headers_map, referer.as_deref(), &cancel_token).await
            } else {
                download_direct(&client, &db, &mut bg_task, &headers_map, referer.as_deref(), &cancel_token).await
            };

            match res {
                Ok(()) => {
                    bg_task.status = "completed".to_string();
                    bg_task.percent = 100.0;
                    bg_task.error = None;
                }
                Err(err) => {
                    if cancel_token.is_cancelled() {
                        bg_task.status = "cancelled".to_string();
                        bg_task.error = None;
                    } else {
                        bg_task.status = "failed".to_string();
                        bg_task.error = Some(err.to_string());
                    }
                }
            }
            let _ = db.upsert_download(&bg_task);

            if let Ok(mut guard) = active.lock() {
                guard.remove(&bg_task.id);
            }
        });

        Ok(task)
    }
}

async fn download_direct(
    client: &reqwest::Client,
    db: &Database,
    task: &mut DownloadTask,
    headers: &HashMap<String, String>,
    referer: Option<&str>,
    cancel: &CancellationToken,
) -> Result<()> {
    let header_map = build_header_map(headers, referer)?;
    let resp = client
        .get(&task.url)
        .headers(header_map)
        .send()
        .await
        .with_context(|| format!("Failed to request download URL: {}", task.url))?
        .error_for_status()
        .with_context(|| format!("HTTP error for download URL: {}", task.url))?;

    task.total_bytes = resp.content_length();
    let _ = db.upsert_download(task);

    let final_path = PathBuf::from(&task.output_path);
    let part_path = PathBuf::from(format!("{}.part", task.output_path));
    let mut file = File::create(&part_path)
        .await
        .with_context(|| format!("Failed to create part file: {}", part_path.display()))?;

    let mut stream = resp.bytes_stream();
    let mut last_persisted_bytes: u64 = 0;

    loop {
        tokio::select! {
            _ = cancel.cancelled() => {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                return Err(anyhow!("Download cancelled"));
            }
            next_chunk = stream.next() => {
                match next_chunk {
                    Some(Ok(chunk)) => {
                        file.write_all(&chunk).await?;
                        task.bytes_downloaded += chunk.len() as u64;
                        if let Some(total) = task.total_bytes {
                            if total > 0 {
                                task.percent = ((task.bytes_downloaded as f64 / total as f64) * 100.0).min(100.0);
                            }
                        }
                        if task.bytes_downloaded.saturating_sub(last_persisted_bytes) >= 256 * 1024 {
                            last_persisted_bytes = task.bytes_downloaded;
                            let _ = db.upsert_download(task);
                        }
                    }
                    Some(Err(e)) => {
                        drop(file);
                        let _ = tokio::fs::remove_file(&part_path).await;
                        return Err(e.into());
                    }
                    None => break,
                }
            }
        }
    }

    file.flush().await?;
    drop(file);
    if final_path.exists() {
        let _ = tokio::fs::remove_file(&final_path).await;
    }
    tokio::fs::rename(&part_path, &final_path).await?;
    Ok(())
}

async fn download_hls(
    client: &reqwest::Client,
    db: &Database,
    task: &mut DownloadTask,
    headers: &HashMap<String, String>,
    referer: Option<&str>,
    cancel: &CancellationToken,
) -> Result<()> {
    if is_ffmpeg_available().await {
        return download_hls_ffmpeg(task, headers, referer, cancel).await;
    }
    download_hls_segments(client, db, task, headers, referer, cancel).await
}

async fn download_hls_ffmpeg(
    task: &mut DownloadTask,
    headers: &HashMap<String, String>,
    referer: Option<&str>,
    cancel: &CancellationToken,
) -> Result<()> {
    let mut cmd = tokio::process::Command::new("ffmpeg");
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut header_lines = Vec::new();
    for (k, v) in headers {
        header_lines.push(format!("{k}: {v}"));
    }
    if let Some(r) = referer {
        if !r.is_empty() && !headers.keys().any(|k| k.eq_ignore_ascii_case("referer")) {
            header_lines.push(format!("Referer: {r}"));
        }
    }
    if !header_lines.is_empty() {
        let joined = format!("{}\r\n", header_lines.join("\r\n"));
        cmd.arg("-headers").arg(joined);
    }

    cmd.arg("-y")
        .arg("-i")
        .arg(&task.url)
        .arg("-c")
        .arg("copy")
        .arg(&task.output_path)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped());

    let mut child = cmd.spawn().context("Failed to spawn ffmpeg")?;
    let mut stderr = child.stderr.take();

    tokio::select! {
        _ = cancel.cancelled() => {
            let _ = child.kill().await;
            let _ = tokio::fs::remove_file(&task.output_path).await;
            Err(anyhow!("Download cancelled"))
        }
        status = child.wait() => {
            let status = status?;
            if !status.success() {
                let mut err_buf = Vec::new();
                if let Some(ref mut s) = stderr {
                    let _ = tokio::io::AsyncReadExt::read_to_end(s, &mut err_buf).await;
                }
                let stderr_str = String::from_utf8_lossy(&err_buf);
                return Err(anyhow!("ffmpeg exited with {}: {}", status, stderr_str.trim()));
            }
            if let Ok(meta) = tokio::fs::metadata(&task.output_path).await {
                task.bytes_downloaded = meta.len();
                task.total_bytes = Some(meta.len());
            }
            Ok(())
        }
    }
}

async fn download_hls_segments(
    client: &reqwest::Client,
    db: &Database,
    task: &mut DownloadTask,
    headers: &HashMap<String, String>,
    referer: Option<&str>,
    cancel: &CancellationToken,
) -> Result<()> {
    let header_map = build_header_map(headers, referer)?;
    let (playlist_url, playlist_text) = fetch_text(client, &task.url, &header_map).await?;

    // If master playlist, pick highest bandwidth variant
    let (media_url, media_text) = if playlist_text.contains("#EXT-X-STREAM-INF") {
        let variant_url = pick_best_variant(&playlist_text, &playlist_url)
            .context("No variant stream found in master m3u8")?;
        fetch_text(client, variant_url.as_str(), &header_map).await?
    } else {
        (playlist_url, playlist_text)
    };

    let segments = extract_hls_segments(&media_text, &media_url);
    if segments.is_empty() {
        return Err(anyhow!("No media segments found in HLS playlist"));
    }

    let final_path = PathBuf::from(&task.output_path);
    let part_path = PathBuf::from(format!("{}.part", task.output_path));
    let mut file = File::create(&part_path).await?;
    let total_segs = segments.len();

    for (idx, seg_url) in segments.into_iter().enumerate() {
        if cancel.is_cancelled() {
            drop(file);
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err(anyhow!("Download cancelled"));
        }

        let seg_resp = tokio::select! {
            _ = cancel.cancelled() => {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                return Err(anyhow!("Download cancelled"));
            }
            r = client.get(seg_url.as_str()).headers(header_map.clone()).send() => {
                r?.error_for_status()?
            }
        };

        let bytes = tokio::select! {
            _ = cancel.cancelled() => {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                return Err(anyhow!("Download cancelled"));
            }
            b = seg_resp.bytes() => b?
        };

        file.write_all(&bytes).await?;
        task.bytes_downloaded += bytes.len() as u64;
        task.percent = (((idx + 1) as f64) / (total_segs as f64)) * 100.0;
        let _ = db.upsert_download(task);
    }

    file.flush().await?;
    drop(file);
    if final_path.exists() {
        let _ = tokio::fs::remove_file(&final_path).await;
    }
    tokio::fs::rename(&part_path, &final_path).await?;
    Ok(())
}

async fn fetch_text(
    client: &reqwest::Client,
    url: &str,
    headers: &HeaderMap,
) -> Result<(Url, String)> {
    let resp = client
        .get(url)
        .headers(headers.clone())
        .send()
        .await?
        .error_for_status()?;
    let final_url = resp.url().clone();
    let text = resp.text().await?;
    Ok((final_url, text))
}

fn pick_best_variant(master: &str, base_url: &Url) -> Option<Url> {
    let mut best_bw: u64 = 0;
    let mut best_url: Option<Url> = None;
    let mut pending_bw: Option<u64> = None;

    for raw in master.lines() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with("#EXT-X-STREAM-INF:") {
            let bw = line
                .split(',')
                .find_map(|part| {
                    let p = part.trim();
                    p.strip_prefix("BANDWIDTH=")
                        .and_then(|v| v.parse::<u64>().ok())
                })
                .unwrap_or(1);
            pending_bw = Some(bw);
        } else if !line.starts_with('#') {
            if let Some(bw) = pending_bw.take() {
                if let Ok(resolved) = base_url.join(line) {
                    if best_url.is_none() || bw > best_bw {
                        best_bw = bw;
                        best_url = Some(resolved);
                    }
                }
            }
        }
    }
    best_url
}

fn extract_hls_segments(playlist: &str, base_url: &Url) -> Vec<Url> {
    let mut out = Vec::new();
    for raw in playlist.lines() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with("#EXT-X-MAP:") {
            if let Some(uri) = extract_quoted_uri(line) {
                if let Ok(resolved) = base_url.join(&uri) {
                    out.push(resolved);
                }
            }
        } else if !line.starts_with('#') {
            if let Ok(resolved) = base_url.join(line) {
                out.push(resolved);
            }
        }
    }
    out
}

fn extract_quoted_uri(line: &str) -> Option<String> {
    let idx = line.find("URI=\"")?;
    let rest = &line[idx + 5..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

async fn is_ffmpeg_available() -> bool {
    let mut cmd = tokio::process::Command::new("ffmpeg");
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.arg("-version")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());

    matches!(cmd.status().await, Ok(s) if s.success())
}

fn build_header_map(headers: &HashMap<String, String>, referer: Option<&str>) -> Result<HeaderMap> {
    let mut map = HeaderMap::new();
    for (k, v) in headers {
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(v),
        ) {
            map.insert(name, val);
        }
    }
    if let Some(r) = referer {
        if !r.is_empty() && !map.contains_key(REFERER) {
            if let Ok(val) = HeaderValue::from_str(r) {
                map.insert(REFERER, val);
            }
        }
    }
    Ok(map)
}

fn is_hls_url(url: &str) -> bool {
    if let Ok(parsed) = Url::parse(url) {
        parsed.path().to_ascii_lowercase().ends_with(".m3u8")
    } else {
        url.to_ascii_lowercase().contains(".m3u8")
    }
}

fn guess_extension(url: &str) -> Option<&'static str> {
    let path = Url::parse(url)
        .map(|u| u.path().to_ascii_lowercase())
        .unwrap_or_else(|_| url.to_ascii_lowercase());
    if path.ends_with(".mkv") {
        Some("mkv")
    } else if path.ends_with(".webm") {
        Some("webm")
    } else if path.ends_with(".ts") {
        Some("ts")
    } else if path.ends_with(".mp4") {
        Some("mp4")
    } else {
        None
    }
}

fn unique_output_path(dir: &Path, base: &str, ext: &str) -> PathBuf {
    let first = dir.join(format!("{base}.{ext}"));
    if !first.exists() {
        return first;
    }
    for i in 1..=10_000 {
        let candidate = dir.join(format!("{base} ({i}).{ext}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    dir.join(format!("{base}-{}.{ext}", Uuid::new_v4()))
}
