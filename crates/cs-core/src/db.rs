use crate::models::{
    AppSettings, BackupBundle, DownloadTask, InstalledPlugin, LibraryItem, RepositoryConfig,
    WatchProgress,
};
pub use crate::paths::{clear_dex_cache, compute_storage_stats};
use anyhow::{anyhow, Context, Result};
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;
use std::sync::Mutex;

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent).with_context(|| {
                    format!("Failed to create parent directory for DB: {}", parent.display())
                })?;
            }
        }

        let conn = Connection::open(path)
            .with_context(|| format!("Failed to open SQLite database at {}", path.display()))?;

        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA foreign_keys = ON;
            ",
        )?;

        let db = Self {
            conn: Mutex::new(conn),
        };
        db.migrate()?;
        Ok(db)
    }

    /// Open an in-memory SQLite database (useful for tests).
    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.migrate()?;
        Ok(db)
    }

    fn migrate(&self) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;

        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS repos (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                url TEXT NOT NULL UNIQUE,
                description TEXT,
                icon_url TEXT,
                plugin_lists_json TEXT NOT NULL DEFAULT '[]',
                enabled INTEGER NOT NULL DEFAULT 1,
                added_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS installed_plugins (
                internal_name TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                repo_url TEXT,
                version INTEGER NOT NULL,
                file_path TEXT NOT NULL,
                sha256 TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                icon_url TEXT,
                description TEXT,
                authors_json TEXT NOT NULL DEFAULT '[]',
                tv_types_json TEXT NOT NULL DEFAULT '[]',
                language TEXT,
                installed_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS library (
                id TEXT PRIMARY KEY,
                api_name TEXT NOT NULL,
                url TEXT NOT NULL,
                name TEXT NOT NULL,
                poster_url TEXT,
                tv_type TEXT,
                status TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS watch_history (
                id TEXT PRIMARY KEY,
                api_name TEXT NOT NULL,
                media_url TEXT NOT NULL,
                episode_data TEXT NOT NULL,
                title TEXT NOT NULL,
                episode_name TEXT,
                season INTEGER,
                episode INTEGER,
                poster_url TEXT,
                position_secs REAL NOT NULL,
                duration_secs REAL NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS downloads (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                episode_name TEXT,
                url TEXT NOT NULL,
                output_path TEXT NOT NULL,
                status TEXT NOT NULL,
                bytes_downloaded INTEGER NOT NULL DEFAULT 0,
                total_bytes INTEGER,
                percent REAL NOT NULL DEFAULT 0.0,
                error TEXT,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                json TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            ",
        )
        .context("Failed to run SQLite migrations")?;

        Ok(())
    }

    // --- Repositories ---

    pub fn list_repos(&self) -> Result<Vec<RepositoryConfig>> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        let mut stmt = conn.prepare(
            "SELECT id, name, url, description, icon_url, plugin_lists_json, enabled, added_at
             FROM repos ORDER BY added_at DESC, name ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            let plugin_lists_json: String = row.get(5)?;
            let plugin_lists: Vec<String> =
                serde_json::from_str(&plugin_lists_json).unwrap_or_default();
            let enabled_int: i64 = row.get(6)?;
            Ok(RepositoryConfig {
                id: row.get(0)?,
                name: row.get(1)?,
                url: row.get(2)?,
                description: row.get(3)?,
                icon_url: row.get(4)?,
                plugin_lists,
                enabled: enabled_int != 0,
                added_at: row.get(7)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_repo(&self, repo: &RepositoryConfig) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        let plugin_lists_json = serde_json::to_string(&repo.plugin_lists)?;
        conn.execute(
            "INSERT INTO repos (id, name, url, description, icon_url, plugin_lists_json, enabled, added_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(url) DO UPDATE SET
                id = excluded.id,
                name = excluded.name,
                description = excluded.description,
                icon_url = excluded.icon_url,
                plugin_lists_json = excluded.plugin_lists_json,
                enabled = excluded.enabled,
                added_at = excluded.added_at",
            params![
                repo.id,
                repo.name,
                repo.url,
                repo.description,
                repo.icon_url,
                plugin_lists_json,
                if repo.enabled { 1 } else { 0 },
                repo.added_at,
            ],
        )?;
        Ok(())
    }

    pub fn delete_repo(&self, id: &str) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        conn.execute("DELETE FROM repos WHERE id = ?1 OR url = ?1", params![id])?;
        Ok(())
    }

    // --- Installed Plugins ---

    pub fn list_installed_plugins(&self) -> Result<Vec<InstalledPlugin>> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        let mut stmt = conn.prepare(
            "SELECT internal_name, name, repo_url, version, file_path, sha256, enabled,
                    icon_url, description, authors_json, tv_types_json, language, installed_at
             FROM installed_plugins ORDER BY name ASC",
        )?;
        let rows = stmt.query_map([], map_installed_plugin_row)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn get_installed_plugin(&self, internal_name: &str) -> Result<Option<InstalledPlugin>> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        conn.query_row(
            "SELECT internal_name, name, repo_url, version, file_path, sha256, enabled,
                    icon_url, description, authors_json, tv_types_json, language, installed_at
             FROM installed_plugins WHERE internal_name = ?1",
            params![internal_name],
            map_installed_plugin_row,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn upsert_installed_plugin(&self, plugin: &InstalledPlugin) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        let authors_json = serde_json::to_string(&plugin.authors)?;
        let tv_types_json = serde_json::to_string(&plugin.tv_types)?;
        conn.execute(
            "INSERT INTO installed_plugins (
                internal_name, name, repo_url, version, file_path, sha256, enabled,
                icon_url, description, authors_json, tv_types_json, language, installed_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
             ON CONFLICT(internal_name) DO UPDATE SET
                name = excluded.name,
                repo_url = excluded.repo_url,
                version = excluded.version,
                file_path = excluded.file_path,
                sha256 = excluded.sha256,
                enabled = excluded.enabled,
                icon_url = excluded.icon_url,
                description = excluded.description,
                authors_json = excluded.authors_json,
                tv_types_json = excluded.tv_types_json,
                language = excluded.language,
                installed_at = excluded.installed_at",
            params![
                plugin.internal_name,
                plugin.name,
                plugin.repo_url,
                plugin.version,
                plugin.file_path,
                plugin.sha256,
                if plugin.enabled { 1 } else { 0 },
                plugin.icon_url,
                plugin.description,
                authors_json,
                tv_types_json,
                plugin.language,
                plugin.installed_at,
            ],
        )?;
        Ok(())
    }

    pub fn set_plugin_enabled(
        &self,
        internal_name: &str,
        enabled: bool,
    ) -> Result<InstalledPlugin> {
        {
            let conn = self
                .conn
                .lock()
                .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
            let changed = conn.execute(
                "UPDATE installed_plugins SET enabled = ?1 WHERE internal_name = ?2",
                params![if enabled { 1 } else { 0 }, internal_name],
            )?;
            if changed == 0 {
                return Err(anyhow!("Plugin '{internal_name}' not found"));
            }
        }
        self.get_installed_plugin(internal_name)?
            .ok_or_else(|| anyhow!("Plugin '{internal_name}' disappeared after update"))
    }

    pub fn delete_installed_plugin(&self, internal_name: &str) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        conn.execute(
            "DELETE FROM installed_plugins WHERE internal_name = ?1",
            params![internal_name],
        )?;
        Ok(())
    }

    // --- Library ---

    pub fn list_library(&self) -> Result<Vec<LibraryItem>> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        let mut stmt = conn.prepare(
            "SELECT id, api_name, url, name, poster_url, tv_type, status, updated_at
             FROM library ORDER BY updated_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(LibraryItem {
                id: row.get(0)?,
                api_name: row.get(1)?,
                url: row.get(2)?,
                name: row.get(3)?,
                poster_url: row.get(4)?,
                tv_type: row.get(5)?,
                status: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_library_item(&self, item: &LibraryItem) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        conn.execute(
            "INSERT INTO library (id, api_name, url, name, poster_url, tv_type, status, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET
                api_name = excluded.api_name,
                url = excluded.url,
                name = excluded.name,
                poster_url = excluded.poster_url,
                tv_type = excluded.tv_type,
                status = excluded.status,
                updated_at = excluded.updated_at",
            params![
                item.id,
                item.api_name,
                item.url,
                item.name,
                item.poster_url,
                item.tv_type,
                item.status,
                item.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn delete_library_item(&self, id: &str) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        conn.execute("DELETE FROM library WHERE id = ?1", params![id])?;
        Ok(())
    }

    // --- Watch History ---

    pub fn list_watch_history(&self) -> Result<Vec<WatchProgress>> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        let mut stmt = conn.prepare(
            "SELECT id, api_name, media_url, episode_data, title, episode_name,
                    season, episode, poster_url, position_secs, duration_secs, updated_at
             FROM watch_history ORDER BY updated_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(WatchProgress {
                id: row.get(0)?,
                api_name: row.get(1)?,
                media_url: row.get(2)?,
                episode_data: row.get(3)?,
                title: row.get(4)?,
                episode_name: row.get(5)?,
                season: row.get(6)?,
                episode: row.get(7)?,
                poster_url: row.get(8)?,
                position_secs: row.get(9)?,
                duration_secs: row.get(10)?,
                updated_at: row.get(11)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_watch_progress(&self, progress: &WatchProgress) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        conn.execute(
            "INSERT INTO watch_history (
                id, api_name, media_url, episode_data, title, episode_name,
                season, episode, poster_url, position_secs, duration_secs, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
             ON CONFLICT(id) DO UPDATE SET
                api_name = excluded.api_name,
                media_url = excluded.media_url,
                episode_data = excluded.episode_data,
                title = excluded.title,
                episode_name = excluded.episode_name,
                season = excluded.season,
                episode = excluded.episode,
                poster_url = excluded.poster_url,
                position_secs = excluded.position_secs,
                duration_secs = excluded.duration_secs,
                updated_at = excluded.updated_at",
            params![
                progress.id,
                progress.api_name,
                progress.media_url,
                progress.episode_data,
                progress.title,
                progress.episode_name,
                progress.season,
                progress.episode,
                progress.poster_url,
                progress.position_secs,
                progress.duration_secs,
                progress.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn clear_watch_history(&self) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        conn.execute("DELETE FROM watch_history", [])?;
        Ok(())
    }

    // --- Downloads ---

    pub fn list_downloads(&self) -> Result<Vec<DownloadTask>> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        let mut stmt = conn.prepare(
            "SELECT id, title, episode_name, url, output_path, status,
                    bytes_downloaded, total_bytes, percent, error, created_at
             FROM downloads ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            let bytes_downloaded: i64 = row.get(6)?;
            let total_bytes: Option<i64> = row.get(7)?;
            Ok(DownloadTask {
                id: row.get(0)?,
                title: row.get(1)?,
                episode_name: row.get(2)?,
                url: row.get(3)?,
                output_path: row.get(4)?,
                status: row.get(5)?,
                bytes_downloaded: bytes_downloaded.max(0) as u64,
                total_bytes: total_bytes.map(|v| v.max(0) as u64),
                percent: row.get(8)?,
                error: row.get(9)?,
                created_at: row.get(10)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_download(&self, task: &DownloadTask) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        conn.execute(
            "INSERT INTO downloads (
                id, title, episode_name, url, output_path, status,
                bytes_downloaded, total_bytes, percent, error, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                episode_name = excluded.episode_name,
                url = excluded.url,
                output_path = excluded.output_path,
                status = excluded.status,
                bytes_downloaded = excluded.bytes_downloaded,
                total_bytes = excluded.total_bytes,
                percent = excluded.percent,
                error = excluded.error,
                created_at = excluded.created_at",
            params![
                task.id,
                task.title,
                task.episode_name,
                task.url,
                task.output_path,
                task.status,
                task.bytes_downloaded as i64,
                task.total_bytes.map(|v| v as i64),
                task.percent,
                task.error,
                task.created_at,
            ],
        )?;
        Ok(())
    }

    pub fn delete_download(&self, id: &str) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        conn.execute("DELETE FROM downloads WHERE id = ?1", params![id])?;
        Ok(())
    }

    // --- Settings ---

    pub fn get_settings(&self) -> Result<AppSettings> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        let raw: Option<String> = conn
            .query_row("SELECT json FROM settings WHERE id = 1", [], |row| row.get(0))
            .optional()?;
        match raw {
            Some(json) => Ok(serde_json::from_str(&json)?),
            None => Ok(AppSettings::default()),
        }
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        let json = serde_json::to_string(settings)?;
        conn.execute(
            "INSERT INTO settings (id, json) VALUES (1, ?1)
             ON CONFLICT(id) DO UPDATE SET json = excluded.json",
            params![json],
        )?;
        Ok(())
    }

    // --- Metadata ---

    pub fn get_meta(&self, key: &str) -> Result<Option<String>> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        conn.query_row(
            "SELECT value FROM meta WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn set_meta(&self, key: &str, value: &str) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| anyhow!("DB lock poisoned: {e}"))?;
        conn.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    // --- Backup & Restore ---

    pub fn export_backup(&self) -> Result<BackupBundle> {
        Ok(BackupBundle {
            version: 1,
            exported_at: chrono::Utc::now().timestamp(),
            repos: self.list_repos()?,
            installed_plugins: self.list_installed_plugins()?,
            library: self.list_library()?,
            watch_history: self.list_watch_history()?,
            settings: self.get_settings()?,
        })
    }

    pub fn import_backup(&self, bundle: &BackupBundle) -> Result<()> {
        for repo in &bundle.repos {
            self.upsert_repo(repo)?;
        }
        for item in &bundle.library {
            self.upsert_library_item(item)?;
        }
        for wp in &bundle.watch_history {
            self.upsert_watch_progress(wp)?;
        }
        self.save_settings(&bundle.settings)?;
        Ok(())
    }
}

fn map_installed_plugin_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<InstalledPlugin> {
    let authors_json: String = row.get(9)?;
    let tv_types_json: String = row.get(10)?;
    let authors: Vec<String> = serde_json::from_str(&authors_json).unwrap_or_default();
    let tv_types: Vec<String> = serde_json::from_str(&tv_types_json).unwrap_or_default();
    let enabled_int: i64 = row.get(6)?;
    Ok(InstalledPlugin {
        internal_name: row.get(0)?,
        name: row.get(1)?,
        repo_url: row.get(2)?,
        version: row.get(3)?,
        file_path: row.get(4)?,
        sha256: row.get(5)?,
        enabled: enabled_int != 0,
        icon_url: row.get(7)?,
        description: row.get(8)?,
        authors,
        tv_types,
        language: row.get(11)?,
        installed_at: row.get(12)?,
    })
}
