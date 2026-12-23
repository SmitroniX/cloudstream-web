use crate::models::StorageStats;
use anyhow::{Context, Result};
use directories::ProjectDirs;
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};

/// Strips Windows extended-length verbatim path prefixes (`\\?\` and `\\?\UNC\`)
/// that break subprocess tools such as OpenJDK's jimage loader.
pub fn strip_windows_verbatim_prefix(path: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        let raw = path.to_string_lossy();
        if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{rest}"));
        }
        if let Some(rest) = raw.strip_prefix(r"\\?\") {
            return PathBuf::from(rest);
        }
    }
    path.to_path_buf()
}

/// Canonicalizes `path` when possible while stripping any Windows `\\?\` verbatim prefix.
pub fn normalize_fs_path(path: &Path) -> PathBuf {
    let resolved = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    strip_windows_verbatim_prefix(&resolved)
}

#[derive(Debug, Clone)]
pub struct AppPaths {
    pub data_dir: PathBuf,
    pub plugins_dir: PathBuf,
    pub dex_cache_dir: PathBuf,
    pub downloads_dir: PathBuf,
    pub db_path: PathBuf,
}

impl AppPaths {
    /// Resolve platform-native directories for CloudStream Desktop.
    pub fn resolve() -> Result<Self> {
        let proj = ProjectDirs::from("dev", "cloudstream", "CloudStreamDesktop")
            .context("Failed to resolve platform project directories")?;

        let data_dir = proj.data_local_dir().to_path_buf();
        let cache_dir = proj.cache_dir().to_path_buf();

        let downloads_dir = directories::UserDirs::new()
            .and_then(|u| u.download_dir().map(|d| d.join("CloudStream")))
            .unwrap_or_else(|| data_dir.join("downloads"));

        let paths = Self {
            plugins_dir: data_dir.join("plugins"),
            dex_cache_dir: cache_dir.join("dex-cache"),
            downloads_dir,
            db_path: data_dir.join("cloudstream.db"),
            data_dir,
        };
        paths.ensure_dirs()?;
        Ok(paths)
    }

    /// Resolve directories anchored at an explicit data directory (e.g. `CS_DATA_DIR` for web/Docker deployments).
    pub fn from_data_dir(data_dir: PathBuf) -> Result<Self> {
        let paths = Self {
            plugins_dir: data_dir.join("plugins"),
            dex_cache_dir: data_dir.join("dex-cache"),
            downloads_dir: data_dir.join("downloads"),
            db_path: data_dir.join("cloudstream.db"),
            data_dir,
        };
        paths.ensure_dirs()?;
        Ok(paths)
    }

    /// Create all required directories if they do not exist.
    pub fn ensure_dirs(&self) -> Result<()> {
        fs::create_dir_all(&self.data_dir)
            .with_context(|| format!("Failed to create data_dir: {}", self.data_dir.display()))?;
        fs::create_dir_all(&self.plugins_dir).with_context(|| {
            format!(
                "Failed to create plugins_dir: {}",
                self.plugins_dir.display()
            )
        })?;
        fs::create_dir_all(&self.dex_cache_dir).with_context(|| {
            format!(
                "Failed to create dex_cache_dir: {}",
                self.dex_cache_dir.display()
            )
        })?;
        fs::create_dir_all(&self.downloads_dir).with_context(|| {
            format!(
                "Failed to create downloads_dir: {}",
                self.downloads_dir.display()
            )
        })?;
        if let Some(parent) = self.db_path.parent() {
            fs::create_dir_all(parent)?;
        }
        Ok(())
    }
}

/// Compute disk usage statistics for CloudStream Desktop data and download directories.
pub fn compute_storage_stats(paths: &AppPaths, download_dir: &Path) -> StorageStats {
    let mut db_bytes = file_size(&paths.db_path);
    for suffix in ["-wal", "-shm"] {
        let mut sidecar = OsString::from(paths.db_path.as_os_str());
        sidecar.push(suffix);
        db_bytes = db_bytes.saturating_add(file_size(Path::new(&sidecar)));
    }

    StorageStats {
        db_bytes,
        plugins_bytes: dir_size(&paths.plugins_dir),
        dex_cache_bytes: dir_size(&paths.dex_cache_dir),
        downloads_bytes: dir_size(download_dir),
        data_dir: paths.data_dir.to_string_lossy().into_owned(),
        downloads_dir: download_dir.to_string_lossy().into_owned(),
    }
}

/// Delete all cached DEX/JAR conversion artifacts in `paths.dex_cache_dir` and return freed bytes.
pub fn clear_dex_cache(paths: &AppPaths) -> Result<u64> {
    if !paths.dex_cache_dir.exists() {
        fs::create_dir_all(&paths.dex_cache_dir).with_context(|| {
            format!(
                "Failed to create dex_cache_dir: {}",
                paths.dex_cache_dir.display()
            )
        })?;
        return Ok(0);
    }

    let mut freed_bytes: u64 = 0;
    for entry in fs::read_dir(&paths.dex_cache_dir).with_context(|| {
        format!(
            "Failed to read dex_cache_dir: {}",
            paths.dex_cache_dir.display()
        )
    })? {
        let entry = entry?;
        let path = entry.path();
        let ft = entry.file_type()?;
        if ft.is_dir() {
            freed_bytes = freed_bytes.saturating_add(dir_size(&path));
            fs::remove_dir_all(&path)
                .with_context(|| format!("Failed to remove cache dir: {}", path.display()))?;
        } else {
            freed_bytes = freed_bytes.saturating_add(entry.metadata().map(|m| m.len()).unwrap_or(0));
            fs::remove_file(&path)
                .with_context(|| format!("Failed to remove cache file: {}", path.display()))?;
        }
    }

    Ok(freed_bytes)
}

fn file_size(path: &Path) -> u64 {
    fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

fn dir_size(path: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };
    let mut total: u64 = 0;
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_dir() {
            total = total.saturating_add(dir_size(&entry.path()));
        } else if ft.is_file() {
            total = total.saturating_add(entry.metadata().map(|m| m.len()).unwrap_or(0));
        }
    }
    total
}
