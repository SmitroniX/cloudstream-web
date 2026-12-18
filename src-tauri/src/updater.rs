use std::cmp::Ordering;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;

const GITHUB_LATEST_RELEASE_URL: &str =
    "https://api.github.com/repos/hehewhy321-afk/cloudstream-desktop/releases/latest";
const MIN_INSTALLER_BYTES: u64 = 1024 * 1024; // 1 MiB
const PROGRESS_EMIT_INTERVAL: Duration = Duration::from_millis(120);
const PROGRESS_EMIT_MIN_BYTES: u64 = 128 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub update_available: bool,
    pub current_version: String,
    pub latest_version: String,
    pub release_name: String,
    pub release_notes: String,
    pub release_url: String,
    pub published_at: Option<String>,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub asset_size: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDownloadProgress {
    pub stage: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: u8,
    pub message: String,
}

#[derive(Debug, Clone, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    body: Option<String>,
    html_url: String,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Clone, Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
    size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum PreReleaseId {
    Numeric(u64),
    Alpha(String),
}

impl Ord for PreReleaseId {
    fn cmp(&self, other: &Self) -> Ordering {
        match (self, other) {
            (Self::Numeric(a), Self::Numeric(b)) => a.cmp(b),
            (Self::Numeric(_), Self::Alpha(_)) => Ordering::Less,
            (Self::Alpha(_), Self::Numeric(_)) => Ordering::Greater,
            (Self::Alpha(a), Self::Alpha(b)) => a.cmp(b),
        }
    }
}

impl PartialOrd for PreReleaseId {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedVersion {
    core: Vec<u64>,
    pre: Option<Vec<PreReleaseId>>,
}

fn parse_version(raw: &str) -> Option<ParsedVersion> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']).trim();
    if trimmed.is_empty() {
        return None;
    }

    // Ignore SemVer build metadata (+...) for precedence comparisons.
    let without_build = trimmed.split('+').next().unwrap_or(trimmed);
    let (core_str, pre_str) = match without_build.split_once('-') {
        Some((core, pre)) if !pre.trim().is_empty() => (core, Some(pre.trim())),
        Some((core, _)) => (core, None),
        None => (without_build, None),
    };

    if core_str.is_empty() {
        return None;
    }

    let mut core = Vec::new();
    for segment in core_str.split('.') {
        let seg = segment.trim();
        if seg.is_empty() {
            return None;
        }
        let num = seg.parse::<u64>().ok()?;
        core.push(num);
    }

    let pre = pre_str.map(|p| {
        p.split('.')
            .filter(|part| !part.is_empty())
            .map(|part| match part.parse::<u64>() {
                Ok(n) => PreReleaseId::Numeric(n),
                Err(_) => PreReleaseId::Alpha(part.to_ascii_lowercase()),
            })
            .collect::<Vec<_>>()
    });

    Some(ParsedVersion { core, pre })
}

fn compare_versions(a: &ParsedVersion, b: &ParsedVersion) -> Ordering {
    let max_len = a.core.len().max(b.core.len());
    for idx in 0..max_len {
        let lhs = a.core.get(idx).copied().unwrap_or(0);
        let rhs = b.core.get(idx).copied().unwrap_or(0);
        match lhs.cmp(&rhs) {
            Ordering::Equal => continue,
            non_eq => return non_eq,
        }
    }

    match (&a.pre, &b.pre) {
        (None, None) => Ordering::Equal,
        // Per SemVer 2.0.0, a normal version has higher precedence than a pre-release.
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(lhs), Some(rhs)) => {
            let min_len = lhs.len().min(rhs.len());
            for idx in 0..min_len {
                match lhs[idx].cmp(&rhs[idx]) {
                    Ordering::Equal => continue,
                    non_eq => return non_eq,
                }
            }
            lhs.len().cmp(&rhs.len())
        }
    }
}

/// Returns `true` when `latest` represents a strictly newer version than `current`.
pub fn is_newer_version(latest: &str, current: &str) -> bool {
    match (parse_version(latest), parse_version(current)) {
        (Some(l), Some(c)) => compare_versions(&l, &c) == Ordering::Greater,
        _ => false,
    }
}

fn normalize_version_tag(raw: &str) -> String {
    raw.trim().trim_start_matches(['v', 'V']).trim().to_string()
}

fn select_best_asset_for_os<'a>(assets: &'a [GitHubAsset], os: &str) -> Option<&'a GitHubAsset> {
    match os {
        "windows" => assets
            .iter()
            .find(|a| a.name.to_ascii_lowercase().ends_with("-setup.exe"))
            .or_else(|| {
                assets
                    .iter()
                    .find(|a| a.name.to_ascii_lowercase().ends_with(".msi"))
            })
            .or_else(|| {
                assets.iter().find(|a| {
                    let lower = a.name.to_ascii_lowercase();
                    lower.contains("cloudstreamdesktop") && lower.ends_with(".exe")
                })
            }),
        "linux" => assets
            .iter()
            .find(|a| a.name.to_ascii_lowercase().ends_with(".appimage"))
            .or_else(|| {
                assets
                    .iter()
                    .find(|a| a.name.to_ascii_lowercase().ends_with(".deb"))
            }),
        _ => None,
    }
}

pub async fn check_latest_release(client: &reqwest::Client) -> Result<UpdateCheckResult, String> {
    let response = client
        .get(GITHUB_LATEST_RELEASE_URL)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Failed to check for updates: {e}"))?;

    if !response.status().is_success() {
        return Err(format!(
            "Update check failed with HTTP status {}",
            response.status()
        ));
    }

    let release: GitHubRelease = response
        .json()
        .await
        .map_err(|e| format!("Failed to parse GitHub release response: {e}"))?;

    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let latest_version = normalize_version_tag(&release.tag_name);
    let update_available = is_newer_version(&release.tag_name, &current_version);

    let release_name = release
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&release.tag_name)
        .to_string();

    let best_asset = select_best_asset_for_os(&release.assets, std::env::consts::OS);

    Ok(UpdateCheckResult {
        update_available,
        current_version,
        latest_version,
        release_name,
        release_notes: release.body.unwrap_or_default(),
        release_url: release.html_url,
        published_at: release.published_at,
        download_url: best_asset.map(|a| a.browser_download_url.clone()),
        asset_name: best_asset.map(|a| a.name.clone()),
        asset_size: best_asset.map(|a| a.size),
    })
}

fn sanitize_asset_name(raw: &str) -> Result<String, String> {
    let base = raw
        .trim()
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .trim();

    if base.is_empty()
        || base == "."
        || base == ".."
        || base.contains('\0')
        || base.contains(':')
        || base.chars().any(char::is_control)
    {
        return Err("Invalid update asset filename".to_string());
    }

    Ok(base.to_string())
}

fn compute_percent(downloaded_bytes: u64, total_bytes: Option<u64>) -> u8 {
    match total_bytes {
        Some(total) if total > 0 => ((downloaded_bytes.saturating_mul(100)) / total).min(100) as u8,
        _ => 0,
    }
}

fn emit_progress(
    app_handle: &AppHandle,
    stage: &str,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    percent: u8,
    message: impl Into<String>,
) {
    let payload = UpdateDownloadProgress {
        stage: stage.to_string(),
        downloaded_bytes,
        total_bytes,
        percent,
        message: message.into(),
    };
    let _ = app_handle.emit_to("main", "app-update-progress", &payload);
}

pub async fn download_and_install(
    app_handle: &AppHandle,
    client: &reqwest::Client,
    download_url: &str,
    asset_name: &str,
) -> Result<String, String> {
    match download_and_install_inner(app_handle, client, download_url, asset_name).await {
        Ok(msg) => Ok(msg),
        Err(err) => {
            emit_progress(app_handle, "error", 0, None, 0, err.clone());
            Err(err)
        }
    }
}

async fn download_and_install_inner(
    app_handle: &AppHandle,
    client: &reqwest::Client,
    download_url: &str,
    asset_name: &str,
) -> Result<String, String> {
    let trimmed_url = download_url.trim();
    if !trimmed_url.starts_with("https://") {
        return Err("Update download URL must use https://".to_string());
    }

    let safe_name = sanitize_asset_name(asset_name)?;
    let updates_dir = std::env::temp_dir().join("CloudStreamDesktop-Updates");
    tokio::fs::create_dir_all(&updates_dir)
        .await
        .map_err(|e| format!("Failed to create updates directory: {e}"))?;

    let target_path = updates_dir.join(&safe_name);
    let part_path = updates_dir.join(format!("{safe_name}.part"));

    let _ = tokio::fs::remove_file(&part_path).await;

    let mut response = client
        .get(trimmed_url)
        .send()
        .await
        .map_err(|e| format!("Failed to download update: {e}"))?;

    if !response.status().is_success() {
        return Err(format!(
            "Update download failed with HTTP status {}",
            response.status()
        ));
    }

    let total_bytes = response.content_length();
    emit_progress(
        app_handle,
        "downloading",
        0,
        total_bytes,
        0,
        format!("Downloading {safe_name}..."),
    );

    let mut file = tokio::fs::File::create(&part_path)
        .await
        .map_err(|e| format!("Failed to create temporary installer file: {e}"))?;

    let mut downloaded_bytes: u64 = 0;
    let mut last_emit_bytes: u64 = 0;
    let mut last_emit_percent: u8 = 0;
    let mut last_emit_at = Instant::now();

    loop {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                if let Err(e) = file.write_all(&chunk).await {
                    drop(file);
                    let _ = tokio::fs::remove_file(&part_path).await;
                    return Err(format!("Failed writing installer file: {e}"));
                }
                downloaded_bytes += chunk.len() as u64;
                let percent = compute_percent(downloaded_bytes, total_bytes);
                let elapsed = last_emit_at.elapsed();
                if percent > last_emit_percent
                    || downloaded_bytes.saturating_sub(last_emit_bytes) >= PROGRESS_EMIT_MIN_BYTES
                    || elapsed >= PROGRESS_EMIT_INTERVAL
                {
                    last_emit_percent = percent;
                    last_emit_bytes = downloaded_bytes;
                    last_emit_at = Instant::now();
                    emit_progress(
                        app_handle,
                        "downloading",
                        downloaded_bytes,
                        total_bytes,
                        percent,
                        format!("Downloading {safe_name}..."),
                    );
                }
            }
            Ok(None) => break,
            Err(e) => {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                return Err(format!("Error while downloading update: {e}"));
            }
        }
    }

    if let Err(e) = file.flush().await {
        drop(file);
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(format!("Failed flushing installer file: {e}"));
    }
    drop(file);

    if downloaded_bytes <= MIN_INSTALLER_BYTES {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(format!(
            "Downloaded installer is too small ({downloaded_bytes} bytes); expected > 1 MiB"
        ));
    }

    if target_path.exists() {
        let _ = tokio::fs::remove_file(&target_path).await;
    }
    tokio::fs::rename(&part_path, &target_path)
        .await
        .map_err(|e| format!("Failed to finalize downloaded installer: {e}"))?;

    emit_progress(
        app_handle,
        "installing",
        downloaded_bytes,
        total_bytes.or(Some(downloaded_bytes)),
        100,
        format!("Launching installer {safe_name}..."),
    );

    launch_installer(app_handle, &target_path, &safe_name)?;

    Ok(format!(
        "Launched installer at {}",
        target_path.to_string_lossy()
    ))
}

fn launch_installer(
    app_handle: &AppHandle,
    installer_path: &Path,
    safe_name: &str,
) -> Result<(), String> {
    let lower_name = safe_name.to_ascii_lowercase();

    #[cfg(target_os = "windows")]
    {
        if lower_name.ends_with(".msi") {
            Command::new("msiexec")
                .arg("/i")
                .arg(installer_path)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|e| format!("Failed to launch MSI installer: {e}"))?;
        } else if lower_name.ends_with(".exe") {
            Command::new(installer_path)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|e| format!("Failed to launch setup installer: {e}"))?;
        } else {
            return Err(format!("Unsupported Windows installer file: {safe_name}"));
        }

        let exit_handle = app_handle.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(500)).await;
            exit_handle.exit(0);
        });

        Ok(())
    }

    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::PermissionsExt;

        let _ = app_handle;
        let _ = lower_name;

        let mut perms = std::fs::metadata(installer_path)
            .map_err(|e| format!("Failed to inspect downloaded installer: {e}"))?
            .permissions();
        perms.set_mode(0o755);
        std::fs::set_permissions(installer_path, perms)
            .map_err(|e| format!("Failed to mark downloaded installer executable: {e}"))?;

        Command::new("xdg-open")
            .arg(installer_path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Failed to open installer with xdg-open: {e}"))?;

        Ok(())
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = (app_handle, installer_path, lower_name);
        Err(format!(
            "Automatic installation is not supported on this platform ({safe_name})"
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_newer_version_basic_and_multidigit() {
        assert!(is_newer_version("0.2.5", "0.2.4"));
        assert!(is_newer_version("0.10.0", "0.2.4"));
        assert!(!is_newer_version("v0.2.4", "0.2.4"));
        assert!(!is_newer_version("0.2.3", "0.2.4"));
    }

    #[test]
    fn test_is_newer_version_prefixes_and_prereleases() {
        assert!(is_newer_version("v0.2.5", "0.2.4"));
        assert!(is_newer_version("V1.0.0", "v0.9.9"));
        assert!(!is_newer_version("0.2.4", "v0.2.4"));
        assert!(!is_newer_version("0.2.4+build.12", "0.2.4"));

        // Pre-release vs stable and pre-release vs older/newer
        assert!(is_newer_version("0.2.5-beta.1", "0.2.4"));
        assert!(!is_newer_version("0.2.5-beta.1", "0.2.5"));
        assert!(is_newer_version("0.2.5", "0.2.5-beta.1"));
        assert!(is_newer_version("0.2.5-rc.2", "0.2.5-rc.1"));
        assert!(is_newer_version("0.2.5-rc.10", "0.2.5-rc.2"));
        assert!(is_newer_version("0.2.5-beta", "0.2.5-alpha"));
        assert!(!is_newer_version("0.2.5-alpha", "0.2.5-beta"));
        assert!(!is_newer_version("", "0.2.4"));
        assert!(!is_newer_version("invalid", "0.2.4"));
    }

    #[test]
    fn test_select_best_asset_windows_and_linux_priority() {
        let assets = vec![
            GitHubAsset {
                name: "CloudStreamDesktop-0.2.5-portable.exe".into(),
                browser_download_url: "https://example.com/portable.exe".into(),
                size: 100,
            },
            GitHubAsset {
                name: "CloudStreamDesktop_0.2.5_x64_en-US.msi".into(),
                browser_download_url: "https://example.com/setup.msi".into(),
                size: 200,
            },
            GitHubAsset {
                name: "CloudStreamDesktop_0.2.5_x64-setup.exe".into(),
                browser_download_url: "https://example.com/setup.exe".into(),
                size: 300,
            },
            GitHubAsset {
                name: "CloudStreamDesktop_0.2.5_amd64.deb".into(),
                browser_download_url: "https://example.com/app.deb".into(),
                size: 400,
            },
            GitHubAsset {
                name: "CloudStreamDesktop_0.2.5_amd64.AppImage".into(),
                browser_download_url: "https://example.com/app.AppImage".into(),
                size: 500,
            },
        ];

        let win_best = select_best_asset_for_os(&assets, "windows").unwrap();
        assert_eq!(win_best.name, "CloudStreamDesktop_0.2.5_x64-setup.exe");

        let win_msi_fallback = select_best_asset_for_os(&assets[0..2], "windows").unwrap();
        assert_eq!(
            win_msi_fallback.name,
            "CloudStreamDesktop_0.2.5_x64_en-US.msi"
        );

        let win_exe_fallback = select_best_asset_for_os(&assets[0..1], "windows").unwrap();
        assert_eq!(
            win_exe_fallback.name,
            "CloudStreamDesktop-0.2.5-portable.exe"
        );

        let linux_best = select_best_asset_for_os(&assets, "linux").unwrap();
        assert_eq!(linux_best.name, "CloudStreamDesktop_0.2.5_amd64.AppImage");

        let linux_deb_fallback = select_best_asset_for_os(&assets[3..4], "linux").unwrap();
        assert_eq!(linux_deb_fallback.name, "CloudStreamDesktop_0.2.5_amd64.deb");
    }

    #[test]
    fn test_sanitize_asset_name() {
        assert_eq!(
            sanitize_asset_name("CloudStreamDesktop-0.2.5-setup.exe").unwrap(),
            "CloudStreamDesktop-0.2.5-setup.exe"
        );
        assert_eq!(
            sanitize_asset_name("../../dir/CloudStreamDesktop-setup.exe").unwrap(),
            "CloudStreamDesktop-setup.exe"
        );
        assert_eq!(
            sanitize_asset_name(r"C:\temp\installer.msi").unwrap(),
            "installer.msi"
        );
        assert!(sanitize_asset_name("").is_err());
        assert!(sanitize_asset_name("..").is_err());
        assert!(sanitize_asset_name("dir/").is_err());
        assert!(sanitize_asset_name("bad:name.exe").is_err());
    }

    #[test]
    fn test_camel_case_serialization_of_updater_structs() {
        let result = UpdateCheckResult {
            update_available: true,
            current_version: "0.2.4".into(),
            latest_version: "0.2.5".into(),
            release_name: "v0.2.5".into(),
            release_notes: "Bug fixes".into(),
            release_url: "https://github.com/hehewhy321-afk/cloudstream-desktop/releases/tag/v0.2.5"
                .into(),
            published_at: Some("2026-12-18T00:00:00Z".into()),
            download_url: Some("https://example.com/setup.exe".into()),
            asset_name: Some("CloudStreamDesktop-0.2.5-setup.exe".into()),
            asset_size: Some(42_000_000),
        };
        let json = serde_json::to_value(&result).unwrap();
        assert_eq!(json["updateAvailable"], true);
        assert_eq!(json["currentVersion"], "0.2.4");
        assert_eq!(json["latestVersion"], "0.2.5");
        assert_eq!(json["releaseName"], "v0.2.5");
        assert_eq!(json["releaseNotes"], "Bug fixes");
        assert!(json["releaseUrl"].is_string());
        assert_eq!(json["publishedAt"], "2026-12-18T00:00:00Z");
        assert_eq!(json["downloadUrl"], "https://example.com/setup.exe");
        assert_eq!(json["assetName"], "CloudStreamDesktop-0.2.5-setup.exe");
        assert_eq!(json["assetSize"], 42_000_000);

        let progress = UpdateDownloadProgress {
            stage: "downloading".into(),
            downloaded_bytes: 512,
            total_bytes: Some(1024),
            percent: 50,
            message: "Downloading...".into(),
        };
        let pjson = serde_json::to_value(&progress).unwrap();
        assert_eq!(pjson["stage"], "downloading");
        assert_eq!(pjson["downloadedBytes"], 512);
        assert_eq!(pjson["totalBytes"], 1024);
        assert_eq!(pjson["percent"], 50);
        assert_eq!(pjson["message"], "Downloading...");
    }
}
