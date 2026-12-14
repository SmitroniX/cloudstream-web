use std::path::{Path, PathBuf};
use std::sync::Arc;

use cs_bridge::SidecarBridge;
use cs_core::db::Database;
use cs_core::downloads::DownloadManager;
use cs_core::models::{InstalledPlugin, RuntimeStatus};
use cs_core::paths::AppPaths;
use cs_proxy::ProxyServer;
use tauri::{AppHandle, Manager};
use tokio::sync::{Mutex, RwLock};
use tokio::task::JoinHandle;
use tracing::{error, info, warn};

/// Shared application state managed by Tauri.
pub struct AppState {
    pub paths: AppPaths,
    pub db: Arc<Database>,
    pub http_client: reqwest::Client,
    pub proxy: Arc<ProxyServer>,
    pub downloads: Arc<DownloadManager>,
    pub bridge: RwLock<Option<Arc<SidecarBridge>>>,
    pub resolved_jar_path: RwLock<Option<PathBuf>>,
    pub last_runtime_error: RwLock<Option<String>>,
    pub mpv_ipc_task: Mutex<Option<JoinHandle<()>>>,
}

impl AppState {
    /// Initializes persistent storage, local proxy, download manager, and attempts to start
    /// the JVM `.cs3` sidecar runtime. Missing Java or JAR does not fail app startup; errors
    /// are recorded and exposed via `get_runtime_status`.
    pub async fn initialize(app_handle: &AppHandle) -> anyhow::Result<Self> {
        let paths = AppPaths::resolve()?;
        paths.ensure_dirs()?;

        let db = Arc::new(Database::open(&paths.db_path)?);
        let http_client = reqwest::Client::builder()
            .user_agent("CloudStreamDesktop/0.1.0")
            .build()?;

        let proxy = Arc::new(ProxyServer::start().await?);
        let downloads = Arc::new(DownloadManager::new(
            Arc::clone(&db),
            http_client.clone(),
        ));

        let jar_path = resolve_jar_path(Some(app_handle));

        let state = Self {
            paths,
            db,
            http_client,
            proxy,
            downloads,
            bridge: RwLock::new(None),
            resolved_jar_path: RwLock::new(jar_path),
            last_runtime_error: RwLock::new(None),
            mpv_ipc_task: Mutex::new(None),
        };

        if let Err(err) = state.start_or_restart_bridge(Some(app_handle)).await {
            warn!("JVM runtime could not start on boot (non-fatal): {err}");
        }

        Ok(state)
    }

    /// Starts (or restarts) the JVM sidecar bridge and loads all enabled plugins from SQLite.
    pub async fn start_or_restart_bridge(
        &self,
        app_handle: Option<&AppHandle>,
    ) -> anyhow::Result<RuntimeStatus> {
        // Shut down existing bridge cleanly if present.
        let existing = { self.bridge.write().await.take() };
        if let Some(old_bridge) = existing {
            if let Err(err) = old_bridge.shutdown().await {
                warn!("Error shutting down previous sidecar bridge: {err}");
            }
        }

        let jar_path = resolve_jar_path(app_handle)
            .or_else(|| self.resolved_jar_path.try_read().ok().and_then(|g| g.clone()));

        {
            *self.resolved_jar_path.write().await = jar_path.clone();
        }

        let Some(jar_path) = jar_path else {
            let msg = "cs3-runtime-all.jar not found in bundled resources or dev build output".to_string();
            *self.last_runtime_error.write().await = Some(msg.clone());
            anyhow::bail!(msg);
        };

        let settings = self.db.get_settings().unwrap_or_default();
        let java_override = settings
            .java_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);

        match SidecarBridge::start(
            jar_path.clone(),
            self.paths.data_dir.clone(),
            self.paths.dex_cache_dir.clone(),
            java_override,
        )
        .await
        {
            Ok(bridge) => {
                let bridge = Arc::new(bridge);
                *self.last_runtime_error.write().await = None;
                *self.bridge.write().await = Some(Arc::clone(&bridge));

                self.load_enabled_plugins(&bridge).await;
                Ok(bridge.status().await)
            }
            Err(err) => {
                let msg = format!("{err:#}");
                *self.last_runtime_error.write().await = Some(msg.clone());
                Err(err)
            }
        }
    }

    /// Loads all enabled plugins recorded in SQLite into the active `SidecarBridge`.
    async fn load_enabled_plugins(&self, bridge: &SidecarBridge) {
        let plugins: Vec<InstalledPlugin> = match self.db.list_installed_plugins() {
            Ok(list) => list,
            Err(err) => {
                error!("Failed to list installed plugins from SQLite: {err}");
                return;
            }
        };

        for plugin in plugins.into_iter().filter(|p| p.enabled) {
            let path = Path::new(&plugin.file_path);
            if !path.exists() {
                warn!(
                    "Skipping enabled plugin '{}' because file does not exist: {}",
                    plugin.internal_name, plugin.file_path
                );
                continue;
            }
            match bridge.load_plugin(&plugin.internal_name, path).await {
                Ok(_) => info!("Loaded enabled plugin '{}'", plugin.internal_name),
                Err(err) => warn!(
                    "Failed to load enabled plugin '{}' on startup: {err}",
                    plugin.internal_name
                ),
            }
        }
    }

    /// Returns a handle to the active `SidecarBridge`, or a helpful error if the runtime is down.
    pub async fn require_bridge(&self) -> Result<Arc<SidecarBridge>, String> {
        if let Some(bridge) = self.bridge.read().await.as_ref() {
            return Ok(Arc::clone(bridge));
        }
        let last_err = self.last_runtime_error.read().await.clone();
        Err(match last_err {
            Some(err) => format!("JVM .cs3 runtime is unavailable: {err}"),
            None => "JVM .cs3 runtime is not running".to_string(),
        })
    }

    /// Builds the current `RuntimeStatus`, even when the sidecar failed to start.
    pub async fn runtime_status(&self) -> RuntimeStatus {
        if let Some(bridge) = self.bridge.read().await.as_ref() {
            return bridge.status().await;
        }

        let jar_path = self
            .resolved_jar_path
            .read()
            .await
            .as_ref()
            .map(|p| p.to_string_lossy().into_owned());
        let last_error = self.last_runtime_error.read().await.clone();

        RuntimeStatus {
            running: false,
            java_path: None,
            java_version: None,
            jar_path,
            loaded_plugins: 0,
            provider_count: 0,
            last_error,
        }
    }

    /// Replaces any running mpv IPC watcher task with a new one.
    pub async fn set_mpv_ipc_task(&self, handle: JoinHandle<()>) {
        let mut guard = self.mpv_ipc_task.lock().await;
        if let Some(prev) = guard.take() {
            prev.abort();
        }
        *guard = Some(handle);
    }

    /// Cleanly terminates background tasks and the JVM sidecar on application exit.
    pub async fn shutdown(&self) {
        if let Some(task) = self.mpv_ipc_task.lock().await.take() {
            task.abort();
        }

        let bridge = self.bridge.write().await.take();
        if let Some(bridge) = bridge {
            if let Err(err) = bridge.shutdown().await {
                warn!("Error shutting down SidecarBridge on exit: {err}");
            }
        }
    }
}

/// Resolves `cs3-runtime-all.jar` across env override, Tauri bundled resource dir,
/// executable-adjacent paths, and local dev workspace build outputs.
pub fn resolve_jar_path(app_handle: Option<&AppHandle>) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(env_path) = std::env::var("CS3_RUNTIME_JAR") {
        let trimmed = env_path.trim();
        if !trimmed.is_empty() {
            candidates.push(PathBuf::from(trimmed));
        }
    }

    if let Some(handle) = app_handle {
        if let Ok(res_dir) = handle.path().resource_dir() {
            candidates.push(res_dir.join("cs3-runtime-all.jar"));
            candidates.push(res_dir.join("_up_").join("cs3-runtime").join("build").join("libs").join("cs3-runtime-all.jar"));
            candidates.push(res_dir.join("cs3-runtime").join("build").join("libs").join("cs3-runtime-all.jar"));
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            candidates.push(exe_dir.join("cs3-runtime-all.jar"));
            candidates.push(exe_dir.join("resources").join("cs3-runtime-all.jar"));
        }
    }

    // Dev workspace relative locations
    candidates.push(PathBuf::from("../cs3-runtime/build/libs/cs3-runtime-all.jar"));
    candidates.push(PathBuf::from("cs3-runtime/build/libs/cs3-runtime-all.jar"));
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("cs3-runtime")
            .join("build")
            .join("libs")
            .join("cs3-runtime-all.jar"),
    );

    for path in candidates {
        if path.is_file() {
            return path.canonicalize().ok().or(Some(path));
        }
    }

    None
}
