use crate::models::{InstalledPlugin, RepositoryConfig, SitePlugin};
use anyhow::{anyhow, Context, Result};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use url::Url;
use uuid::Uuid;
use zip::ZipArchive;

pub struct RepoManager;

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Cs3Manifest {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    internal_name: Option<String>,
    #[serde(default)]
    version: Option<i64>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    authors: Option<Vec<String>>,
    #[serde(default)]
    tv_types: Option<Vec<String>>,
    #[serde(default)]
    language: Option<String>,
    #[serde(default)]
    icon_url: Option<String>,
    #[serde(default)]
    plugin_class_name: Option<String>,
}

impl RepoManager {
    /// Fetch a repository configuration (`repo.json`) or synthesize one if `url` points directly to `plugins.json`.
    pub async fn fetch_repo(client: &reqwest::Client, url: &str) -> Result<RepositoryConfig> {
        let resp = client
            .get(url)
            .send()
            .await
            .with_context(|| format!("Failed to fetch repository URL: {url}"))?
            .error_for_status()
            .with_context(|| format!("HTTP error fetching repository URL: {url}"))?;

        let final_url = resp.url().clone();
        let value: serde_json::Value = resp
            .json()
            .await
            .with_context(|| format!("Invalid JSON from repository URL: {url}"))?;

        if value.is_array() {
            let fallback_name = final_url
                .host_str()
                .unwrap_or("Custom Repository")
                .to_string();
            return Ok(RepositoryConfig {
                id: Uuid::new_v4().to_string(),
                name: fallback_name,
                url: final_url.to_string(),
                description: None,
                icon_url: None,
                plugin_lists: vec![final_url.to_string()],
                enabled: true,
                added_at: chrono::Utc::now().timestamp(),
            });
        }

        let mut repo: RepositoryConfig = serde_json::from_value(value)
            .with_context(|| format!("Failed to parse RepositoryConfig from {url}"))?;

        if repo.id.is_empty() {
            repo.id = Uuid::new_v4().to_string();
        }
        if repo.url.is_empty() {
            repo.url = final_url.to_string();
        }
        if repo.name.is_empty() {
            repo.name = final_url
                .host_str()
                .unwrap_or("CloudStream Repository")
                .to_string();
        }
        if repo.added_at == 0 {
            repo.added_at = chrono::Utc::now().timestamp();
        }

        // Resolve any relative pluginLists URLs against final_url
        let mut resolved_lists = Vec::with_capacity(repo.plugin_lists.len());
        for list_url in &repo.plugin_lists {
            if let Ok(joined) = final_url.join(list_url) {
                resolved_lists.push(joined.to_string());
            } else {
                resolved_lists.push(list_url.clone());
            }
        }
        repo.plugin_lists = resolved_lists;

        Ok(repo)
    }

    /// Fetch all plugins listed by a repository (`repo.json` -> `pluginLists` -> `plugins.json`, or direct `plugins.json`).
    pub async fn fetch_repo_plugins(
        client: &reqwest::Client,
        repo_url: &str,
    ) -> Result<Vec<SitePlugin>> {
        let resp = client
            .get(repo_url)
            .send()
            .await
            .with_context(|| format!("Failed to fetch repo/plugins URL: {repo_url}"))?
            .error_for_status()
            .with_context(|| format!("HTTP error fetching repo/plugins URL: {repo_url}"))?;

        let final_url = resp.url().clone();
        let value: serde_json::Value = resp
            .json()
            .await
            .with_context(|| format!("Invalid JSON from {repo_url}"))?;

        if value.is_array() {
            let mut plugins: Vec<SitePlugin> = serde_json::from_value(value)
                .with_context(|| format!("Failed to parse plugins array from {repo_url}"))?;
            normalize_plugins(&mut plugins, &final_url, repo_url);
            return Ok(plugins);
        }

        let repo: RepositoryConfig = serde_json::from_value(value)
            .with_context(|| format!("Failed to parse repo.json from {repo_url}"))?;

        let mut all_plugins = Vec::new();
        for list_entry in &repo.plugin_lists {
            let list_url = final_url
                .join(list_entry)
                .map(|u| u.to_string())
                .unwrap_or_else(|_| list_entry.clone());

            let list_resp = client
                .get(&list_url)
                .send()
                .await
                .with_context(|| format!("Failed to fetch plugin list: {list_url}"))?
                .error_for_status()
                .with_context(|| format!("HTTP error fetching plugin list: {list_url}"))?;

            let list_final_url = list_resp.url().clone();
            let mut plugins: Vec<SitePlugin> = list_resp
                .json()
                .await
                .with_context(|| format!("Failed to parse plugins JSON from {list_url}"))?;

            normalize_plugins(&mut plugins, &list_final_url, repo_url);
            all_plugins.extend(plugins);
        }

        Ok(all_plugins)
    }

    /// Download a `.cs3` plugin atomically, validate ZIP + `manifest.json`, compute SHA-256, and save to `plugins_dir`.
    pub async fn download_plugin_cs3(
        client: &reqwest::Client,
        plugin: &SitePlugin,
        plugins_dir: &Path,
    ) -> Result<InstalledPlugin> {
        fs::create_dir_all(plugins_dir).with_context(|| {
            format!(
                "Failed to create plugins directory: {}",
                plugins_dir.display()
            )
        })?;

        let resp = client
            .get(&plugin.url)
            .send()
            .await
            .with_context(|| format!("Failed to download plugin from {}", plugin.url))?
            .error_for_status()
            .with_context(|| format!("HTTP error downloading plugin from {}", plugin.url))?;

        let bytes = resp
            .bytes()
            .await
            .with_context(|| format!("Failed to read plugin bytes from {}", plugin.url))?;

        let tmp_path = plugins_dir.join(format!(".tmp-{}.cs3", Uuid::new_v4()));
        {
            let mut f = File::create(&tmp_path).with_context(|| {
                format!("Failed to create temporary plugin file: {}", tmp_path.display())
            })?;
            f.write_all(&bytes)?;
            f.sync_all()?;
        }

        let validation = validate_cs3_file(&tmp_path);
        let (manifest, sha256) = match validation {
            Ok(res) => res,
            Err(err) => {
                let _ = fs::remove_file(&tmp_path);
                return Err(err);
            }
        };

        let internal_name = non_empty_first(&[
            Some(plugin.internal_name.as_str()),
            manifest.internal_name.as_deref(),
            Some(plugin.name.as_str()),
            manifest.name.as_deref(),
        ])
        .unwrap_or_else(|| "plugin".to_string());

        let name = non_empty_first(&[
            Some(plugin.name.as_str()),
            manifest.name.as_deref(),
            Some(internal_name.as_str()),
        ])
        .unwrap_or_else(|| internal_name.clone());

        let dest_path = plugins_dir.join(format!("{}.cs3", sanitize_filename(&internal_name)));
        atomic_replace(&tmp_path, &dest_path)?;

        Ok(InstalledPlugin {
            internal_name,
            name,
            repo_url: plugin
                .repo_url
                .clone()
                .or_else(|| plugin.repository_url.clone()),
            version: if plugin.version != 0 {
                plugin.version
            } else {
                manifest.version.unwrap_or(1)
            },
            file_path: dest_path.to_string_lossy().to_string(),
            sha256,
            enabled: true,
            icon_url: plugin.icon_url.clone().or(manifest.icon_url),
            description: plugin.description.clone().or(manifest.description),
            authors: if !plugin.authors.is_empty() {
                plugin.authors.clone()
            } else {
                manifest.authors.unwrap_or_default()
            },
            tv_types: if !plugin.tv_types.is_empty() {
                plugin.tv_types.clone()
            } else {
                manifest.tv_types.unwrap_or_default()
            },
            language: plugin.language.clone().or(manifest.language),
            installed_at: chrono::Utc::now().timestamp(),
        })
    }

    /// Validate and import a local `.cs3` file into `plugins_dir`.
    pub fn import_local_cs3(src_path: &Path, plugins_dir: &Path) -> Result<InstalledPlugin> {
        if !src_path.exists() {
            return Err(anyhow!(
                "Local plugin file does not exist: {}",
                src_path.display()
            ));
        }

        fs::create_dir_all(plugins_dir).with_context(|| {
            format!(
                "Failed to create plugins directory: {}",
                plugins_dir.display()
            )
        })?;

        let (manifest, sha256) = validate_cs3_file(src_path)?;

        let stem = src_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("local-plugin");

        let internal_name = non_empty_first(&[
            manifest.internal_name.as_deref(),
            manifest.name.as_deref(),
            manifest
                .plugin_class_name
                .as_deref()
                .and_then(|c| c.rsplit('.').next()),
            Some(stem),
        ])
        .unwrap_or_else(|| stem.to_string());

        let name = non_empty_first(&[manifest.name.as_deref(), Some(internal_name.as_str())])
            .unwrap_or_else(|| internal_name.clone());

        let dest_path = plugins_dir.join(format!("{}.cs3", sanitize_filename(&internal_name)));

        let same_file = match (fs::canonicalize(src_path), fs::canonicalize(&dest_path)) {
            (Ok(a), Ok(b)) => a == b,
            _ => false,
        };

        if !same_file {
            let tmp_path = plugins_dir.join(format!(".tmp-{}.cs3", Uuid::new_v4()));
            if let Err(err) = fs::copy(src_path, &tmp_path) {
                let _ = fs::remove_file(&tmp_path);
                return Err(err).with_context(|| {
                    format!("Failed to copy {} to {}", src_path.display(), tmp_path.display())
                });
            }
            atomic_replace(&tmp_path, &dest_path)?;
        }

        Ok(InstalledPlugin {
            internal_name,
            name,
            repo_url: None,
            version: manifest.version.unwrap_or(1),
            file_path: dest_path.to_string_lossy().to_string(),
            sha256,
            enabled: true,
            icon_url: manifest.icon_url,
            description: manifest.description,
            authors: manifest.authors.unwrap_or_default(),
            tv_types: manifest.tv_types.unwrap_or_default(),
            language: manifest.language,
            installed_at: chrono::Utc::now().timestamp(),
        })
    }
}

fn normalize_plugins(plugins: &mut [SitePlugin], list_url: &Url, repo_url: &str) {
    for p in plugins.iter_mut() {
        if p.internal_name.trim().is_empty() {
            p.internal_name = p.name.clone();
        }
        if p.repo_url.is_none() {
            p.repo_url = Some(repo_url.to_string());
        }
        if !p.url.is_empty() {
            if let Ok(resolved) = list_url.join(&p.url) {
                p.url = resolved.to_string();
            }
        }
    }
}

fn validate_cs3_file(path: &Path) -> Result<(Cs3Manifest, String)> {
    let mut file =
        File::open(path).with_context(|| format!("Failed to open .cs3 file: {}", path.display()))?;

    let mut magic = [0u8; 4];
    let n = file.read(&mut magic)?;
    if n < 4 || magic != [0x50, 0x4B, 0x03, 0x04] {
        return Err(anyhow!(
            "Invalid .cs3 file (missing ZIP magic PK\\x03\\x04): {}",
            path.display()
        ));
    }

    // Compute SHA-256 over the full file
    let mut hasher = Sha256::new();
    hasher.update(&magic[..n]);
    let mut buf = [0u8; 64 * 1024];
    loop {
        let read = file.read(&mut buf)?;
        if read == 0 {
            break;
        }
        hasher.update(&buf[..read]);
    }
    let sha256 = hex::encode(hasher.finalize());

    // Re-open for ZIP inspection & manifest.json verification
    let zip_file = File::open(path)?;
    let mut archive = ZipArchive::new(zip_file)
        .with_context(|| format!("Corrupt ZIP archive in .cs3: {}", path.display()))?;

    let mut manifest_entry = archive.by_name("manifest.json").with_context(|| {
        format!(
            "Invalid .cs3 plugin: missing manifest.json in {}",
            path.display()
        )
    })?;

    let mut manifest_str = String::new();
    manifest_entry
        .read_to_string(&mut manifest_str)
        .context("Failed to read manifest.json from .cs3")?;

    let manifest: Cs3Manifest = serde_json::from_str(&manifest_str)
        .context("Invalid JSON in .cs3 manifest.json")?;

    Ok((manifest, sha256))
}

fn atomic_replace(tmp_path: &Path, dest_path: &Path) -> Result<()> {
    if dest_path.exists() {
        let _ = fs::remove_file(dest_path);
    }
    fs::rename(tmp_path, dest_path).with_context(|| {
        format!(
            "Failed to move {} to {}",
            tmp_path.display(),
            dest_path.display()
        )
    })
}

fn non_empty_first(candidates: &[Option<&str>]) -> Option<String> {
    candidates
        .iter()
        .flatten()
        .map(|s| s.trim())
        .find(|s| !s.is_empty())
        .map(|s| s.to_string())
}

pub(crate) fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "download".to_string()
    } else {
        trimmed.to_string()
    }
}

#[allow(dead_code)]
fn _unused_pathbuf_marker(_: PathBuf) {}
