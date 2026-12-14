use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use cs_bridge::{BridgeConfig, SidecarBridge};
use cs_core::db::Database;
use cs_core::downloads::DownloadManager;
use cs_core::models::{AppSettings, InstalledPlugin, ProviderInfo, RepositoryConfig, RuntimeStatus};
use cs_core::paths::AppPaths;
use cs_core::repo::{RepoManager, DEFAULT_RAGHAV_REPO_URL};
use cs_proxy::ProxyServer;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{Mutex, RwLock};
use tokio::task::JoinHandle;
use tracing::{error, info, warn};
use uuid::Uuid;

const DEFAULT_HTTP_USER_AGENT: &str = "CloudStreamDesktop/0.1.0";

/// Shared application state managed by Tauri.
pub struct AppState {
    pub app_handle: AppHandle,
    pub paths: AppPaths,
    pub db: Arc<Database>,
    http_client: std::sync::RwLock<reqwest::Client>,
    pub proxy: Arc<ProxyServer>,
    pub downloads: Arc<DownloadManager>,
    pub bridge: RwLock<Option<Arc<SidecarBridge>>>,
    pub resolved_jar_path: RwLock<Option<PathBuf>>,
    pub last_runtime_error: RwLock<Option<String>>,
    pub mpv_ipc_task: Mutex<Option<JoinHandle<()>>>,
    pub pending_deep_link: std::sync::Mutex<Option<String>>,
}

impl AppState {
    /// Initializes persistent storage, local proxy, and download manager without blocking
    /// the main window on network seeding or JVM sidecar startup.
    pub async fn initialize(
        app_handle: &AppHandle,
        initial_deep_link: Option<String>,
    ) -> anyhow::Result<Self> {
        let paths = AppPaths::resolve()?;
        paths.ensure_dirs()?;

        let db = Arc::new(Database::open(&paths.db_path)?);
        let settings = db.get_settings().unwrap_or_default();

        let http_client = build_http_client(&settings).unwrap_or_else(|err| {
            warn!("Failed to build configured HTTP client on startup ({err}); falling back to defaults");
            reqwest::Client::builder()
                .user_agent(DEFAULT_HTTP_USER_AGENT)
                .build()
                .expect("default reqwest client")
        });

        let proxy = match ProxyServer::start_with_config(
            settings.custom_user_agent.clone(),
            settings.http_proxy_url.clone(),
            settings.allow_insecure_ssl,
        )
        .await
        {
            Ok(p) => Arc::new(p),
            Err(err) => {
                warn!("Failed to start cs-proxy with saved network settings ({err}); falling back to defaults");
                Arc::new(ProxyServer::start().await?)
            }
        };

        let downloads = Arc::new(DownloadManager::new(
            Arc::clone(&db),
            http_client.clone(),
        ));

        let jar_path = resolve_jar_path(Some(app_handle));

        Ok(Self {
            app_handle: app_handle.clone(),
            paths,
            db,
            http_client: std::sync::RwLock::new(http_client),
            proxy,
            downloads,
            bridge: RwLock::new(None),
            resolved_jar_path: RwLock::new(jar_path),
            last_runtime_error: RwLock::new(None),
            mpv_ipc_task: Mutex::new(None),
            pending_deep_link: std::sync::Mutex::new(initial_deep_link),
        })
    }

    /// Runs background startup tasks: default repository seeding, JVM sidecar boot + plugin
    /// loading, `"plugins-loaded"` event emission, and pending deep-link notification.
    pub async fn run_startup_tasks(&self) {
        self.seed_default_repo_if_needed().await;

        if let Err(err) = self.start_or_restart_bridge(Some(&self.app_handle)).await {
            warn!("JVM runtime could not start on boot (non-fatal): {err}");
            let _ = self.emit_plugins_loaded().await;
        }

        if let Ok(guard) = self.pending_deep_link.lock() {
            if let Some(url) = guard.as_ref() {
                let _ = self.app_handle.emit("deep-link-repo", url.clone());
            }
        }
    }

    /// Seeds the default Raghav community repository once on first launch when no repos exist.
    pub async fn seed_default_repo_if_needed(&self) {
        let already_seeded = match self.db.get_meta("default_repo_seeded") {
            Ok(val) => val.is_some(),
            Err(err) => {
                warn!("Failed reading default_repo_seeded meta flag: {err}");
                return;
            }
        };
        if already_seeded {
            return;
        }

        let existing_repos = match self.db.list_repos() {
            Ok(list) => list,
            Err(err) => {
                warn!("Failed listing repositories before default seeding: {err}");
                return;
            }
        };
        if !existing_repos.is_empty() {
            let _ = self.db.set_meta("default_repo_seeded", "1");
            return;
        }

        let client = self.http_client();
        let repo = match tokio::time::timeout(
            Duration::from_secs(6),
            RepoManager::fetch_repo(&client, DEFAULT_RAGHAV_REPO_URL),
        )
        .await
        {
            Ok(Ok(fetched)) => fetched,
            Ok(Err(err)) => {
                warn!("Could not fetch default Raghav repo online ({err}); using offline metadata");
                fallback_raghav_repo()
            }
            Err(_) => {
                warn!("Timed out fetching default Raghav repo; using offline metadata");
                fallback_raghav_repo()
            }
        };

        if let Err(err) = self.db.upsert_repo(&repo) {
            warn!("Failed to persist seeded default Raghav repository: {err}");
            return;
        }

        if let Err(err) = self.db.set_meta("default_repo_seeded", "1") {
            warn!("Failed to record default_repo_seeded meta flag: {err}");
        } else {
            info!("Seeded default repository '{}'", repo.name);
        }
    }

    /// Returns a cloned `reqwest::Client` configured with current network settings.
    pub fn http_client(&self) -> reqwest::Client {
        self.http_client
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    /// Reconfigures both `ProxyServer` and the shared `reqwest::Client` from `AppSettings`.
    pub fn reconfigure_network(&self, settings: &AppSettings) -> anyhow::Result<()> {
        let next_client = build_http_client(settings)?;
        self.proxy.configure_network(
            settings.custom_user_agent.clone(),
            settings.http_proxy_url.clone(),
            settings.allow_insecure_ssl,
        )?;
        let mut guard = self
            .http_client
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *guard = next_client;
        Ok(())
    }

    /// Queries current providers from the bridge and emits `"plugins-loaded"` to the frontend.
    pub async fn emit_plugins_loaded(&self) -> Vec<ProviderInfo> {
        let providers = if let Some(bridge) = self.bridge.read().await.as_ref().cloned() {
            match bridge.list_providers().await {
                Ok(list) => list,
                Err(err) => {
                    warn!("Failed listing providers for plugins-loaded event: {err}");
                    Vec::new()
                }
            }
        } else {
            Vec::new()
        };

        if let Err(err) = self.app_handle.emit("plugins-loaded", &providers) {
            warn!("Failed emitting plugins-loaded event: {err}");
        }
        providers
    }

    /// Applies network and runtime sidecar changes when settings are saved or imported.
    pub async fn apply_updated_settings(
        &self,
        app_handle: &AppHandle,
        prev: &AppSettings,
        next: &AppSettings,
    ) -> anyhow::Result<()> {
        let network_changed = prev.custom_user_agent != next.custom_user_agent
            || prev.http_proxy_url != next.http_proxy_url
            || prev.allow_insecure_ssl != next.allow_insecure_ssl;

        if network_changed {
            self.reconfigure_network(next)?;
        }

        let sidecar_changed = network_changed
            || prev.java_path != next.java_path
            || prev.jvm_max_heap_mb != next.jvm_max_heap_mb
            || prev.provider_timeout_secs != next.provider_timeout_secs
            || prev.dns_provider != next.dns_provider;

        if sidecar_changed {
            if let Err(err) = self.start_or_restart_bridge(Some(app_handle)).await {
                warn!("Sidecar restart after settings update failed: {err}");
            }
        }

        Ok(())
    }

    /// Starts (or restarts) the JVM sidecar bridge, loads all enabled plugins from SQLite,
    /// and emits `"plugins-loaded"`.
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

        let effective_handle = app_handle.or(Some(&self.app_handle));
        let jar_path = resolve_jar_path(effective_handle)
            .or_else(|| self.resolved_jar_path.try_read().ok().and_then(|g| g.clone()));

        {
            *self.resolved_jar_path.write().await = jar_path.clone();
        }

        let Some(jar_path) = jar_path else {
            let msg =
                "cs3-runtime-all.jar not found in bundled resources or dev build output"
                    .to_string();
            *self.last_runtime_error.write().await = Some(msg.clone());
            anyhow::bail!(msg);
        };

        let settings = self.db.get_settings().unwrap_or_default();
        let mut config = BridgeConfig::from_settings(&settings);
        config.bundled_java_path = resolve_bundled_java_path(effective_handle);

        match SidecarBridge::start_with_config(
            jar_path.clone(),
            self.paths.data_dir.clone(),
            self.paths.dex_cache_dir.clone(),
            config,
        )
        .await
        {
            Ok(bridge) => {
                let bridge = Arc::new(bridge);
                *self.last_runtime_error.write().await = None;
                *self.bridge.write().await = Some(Arc::clone(&bridge));

                self.load_enabled_plugins(&bridge).await;
                let _ = self.emit_plugins_loaded().await;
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

fn build_http_client(settings: &AppSettings) -> anyhow::Result<reqwest::Client> {
    let user_agent = settings
        .custom_user_agent
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_HTTP_USER_AGENT);

    let mut builder = reqwest::Client::builder()
        .user_agent(user_agent)
        .connect_timeout(Duration::from_secs(15));

    if let Some(proxy_url) = settings
        .http_proxy_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let proxy = reqwest::Proxy::all(proxy_url)?;
        builder = builder.proxy(proxy);
    }

    if settings.allow_insecure_ssl {
        builder = builder.danger_accept_invalid_certs(true);
    }

    Ok(builder.build()?)
}

fn fallback_raghav_repo() -> RepositoryConfig {
    RepositoryConfig {
        id: Uuid::new_v4().to_string(),
        name: "raghav repo".to_string(),
        url: DEFAULT_RAGHAV_REPO_URL.to_string(),
        description: Some("Default pre-seeded community repository".to_string()),
        icon_url: None,
        plugin_lists: vec![
            "https://raw.githubusercontent.com/KSHITIJ8473/raghav/builds/plugins.json".to_string(),
        ],
        enabled: true,
        added_at: chrono::Utc::now().timestamp(),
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
            candidates.push(res_dir.join("resources").join("cs3-runtime-all.jar"));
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

/// Resolves the bundled JRE `java` executable from Tauri's `resource_dir` or executable-adjacent
/// `resources/jre` / `jre` directories.
pub fn resolve_bundled_java_path(app_handle: Option<&AppHandle>) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    let bin_names: &[&str] = if cfg!(windows) {
        &["java.exe", "java"]
    } else {
        &["java"]
    };

    if let Some(handle) = app_handle {
        if let Ok(res_dir) = handle.path().resource_dir() {
            for bin in bin_names {
                candidates.push(res_dir.join("resources").join("jre").join("bin").join(bin));
                candidates.push(res_dir.join("jre").join("bin").join(bin));
            }
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            for bin in bin_names {
                candidates.push(exe_dir.join("resources").join("jre").join("bin").join(bin));
                candidates.push(exe_dir.join("jre").join("bin").join(bin));
            }
        }
    }

    for path in candidates {
        if path.is_file() {
            return path.canonicalize().ok().or(Some(path));
        }
    }

    None
}
