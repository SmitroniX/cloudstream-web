use anyhow::{Context, Result};
use directories::ProjectDirs;
use std::fs;
use std::path::PathBuf;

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
