use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use cs_bridge::{discover_java, BridgeConfig, SidecarBridge};
use cs_core::db::Database;
use cs_core::downloads::DownloadManager;
use cs_core::models::{AppSettings, InstalledPlugin, ProviderInfo, RepositoryConfig, RuntimeStatus};
use cs_core::paths::AppPaths;
use cs_core::repo::{RepoManager, DEFAULT_RAGHAV_REPO_URL};
use cs_proxy::{DohProvider, DohResolver, ProxyServer};
use serde::Serialize;
use tokio::sync::{broadcast, RwLock};
use tracing::{info, warn};
use uuid::Uuid;

use crate::auth::AuthConfig;
use crate::metadata::MetadataCache;

const DEFAULT_HTTP_USER_AGENT: &str = "CloudStreamWeb/0.2.9";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeBootState {
    pub phase: String,
    pub message: String,
    pub percent: u8,
}

#[derive(Debug, Clone, Serialize)]
pub struct WebEvent {
    pub event: String,
    pub payload: serde_json::Value,
}

pub struct WebAppState {
    pub paths: AppPaths,
    pub db: Arc<Database>,
    http_client: std::sync::RwLock<reqwest::Client>,
    pub proxy: Arc<ProxyServer>,
    pub downloads: Arc<DownloadManager>,
    pub bridge: RwLock<Option<Arc<SidecarBridge>>>,
    pub resolved_jar_path: RwLock<Option<PathBuf>>,
    pub last_java_path: RwLock<Option<PathBuf>>,
    pub last_runtime_error: RwLock<Option<String>>,
    pub last_runtime_logs: RwLock<Vec<String>>,
    pub boot_state: std::sync::Mutex<RuntimeBootState>,
    pub metadata_cache: MetadataCache,
    pub events_tx: broadcast::Sender<WebEvent>,
    pub listen_port: u16,
}

impl WebAppState {
    pub fn initialize(
        listen_port: u16,
        auth: Arc<AuthConfig>,
        block_private_ips: bool,
    ) -> anyhow::Result<(Self, Router)> {
        let paths = match std::env::var("CS_DATA_DIR")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
        {
            Some(dir) => AppPaths::from_data_dir(PathBuf::from(dir))?,
            None => AppPaths::resolve()?,
        };
        paths.ensure_dirs()?;

        let db = Arc::new(Database::open(&paths.db_path)?);
        let settings = db.get_settings().unwrap_or_default();

        let http_client = build_http_client(&settings).unwrap_or_else(|err| {
            warn!("Failed to build configured HTTP client ({err}); falling back to defaults");
            reqwest::Client::builder()
                .user_agent(DEFAULT_HTTP_USER_AGENT)
                .build()
                .expect("default reqwest client")
        });

        let internal_base = format!("http://127.0.0.1:{listen_port}/proxy");
        let internal_suffix = if auth.is_enabled() {
            auth.internal_query_suffix()
        } else {
            String::new()
        };

        let (proxy, proxy_router) = ProxyServer::new_embedded(
            "/proxy".to_string(),
            internal_base,
            internal_suffix,
            settings.custom_user_agent.clone(),
            settings.http_proxy_url.clone(),
            settings.allow_insecure_ssl,
            Some(settings.dns_provider.clone()),
            Some(settings.stream_performance_mode.clone()),
            block_private_ips,
        )?;

        let downloads = Arc::new(DownloadManager::new(Arc::clone(&db), http_client.clone()));
        let jar_path = resolve_jar_path();
        let (events_tx, _) = broadcast::channel(256);

        let state = Self {
            paths,
            db,
            http_client: std::sync::RwLock::new(http_client),
            proxy: Arc::new(proxy),
            downloads,
            bridge: RwLock::new(None),
            resolved_jar_path: RwLock::new(jar_path),
            last_java_path: RwLock::new(None),
            last_runtime_error: RwLock::new(None),
            last_runtime_logs: RwLock::new(Vec::new()),
            boot_state: std::sync::Mutex::new(RuntimeBootState {
                phase: "starting".to_string(),
                message: "Preparing CloudStream runtime...".to_string(),
                percent: 10,
            }),
            metadata_cache: MetadataCache::new(),
            events_tx,
            listen_port,
        };

        Ok((state, proxy_router))
    }

    pub fn emit_event<T: Serialize>(&self, event: &str, payload: &T) {
        if let Ok(val) = serde_json::to_value(payload) {
            let _ = self.events_tx.send(WebEvent {
                event: event.to_string(),
                payload: val,
            });
        }
    }

    pub fn set_boot_state(&self, phase: &str, message: &str, percent: u8) {
        let next = RuntimeBootState {
            phase: phase.to_string(),
            message: message.to_string(),
            percent,
        };
        {
            let mut guard = self
                .boot_state
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            *guard = next.clone();
        }
        self.emit_event("runtime-status", &next);
    }

    pub fn get_boot_state(&self) -> RuntimeBootState {
        self.boot_state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn http_client(&self) -> reqwest::Client {
        self.http_client
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn reconfigure_network(&self, settings: &AppSettings) -> anyhow::Result<()> {
        let next_client = build_http_client(settings)?;
        self.proxy.configure_network(
            settings.custom_user_agent.clone(),
            settings.http_proxy_url.clone(),
            settings.allow_insecure_ssl,
            Some(settings.dns_provider.clone()),
            Some(settings.stream_performance_mode.clone()),
        )?;
        let mut guard = self
            .http_client
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *guard = next_client;
        Ok(())
    }

    pub async fn run_startup_tasks(&self) {
        self.set_boot_state("starting", "Starting JVM extension runtime...", 50);

        match self.start_bridge_only().await {
            Ok(bridge) => {
                self.set_boot_state("loading_plugins", "Loading installed extensions...", 85);
                self.seed_default_repo_if_needed().await;
                self.load_enabled_plugins(&bridge).await;
                let _ = self.emit_plugins_loaded().await;
                self.set_boot_state("ready", "Ready", 100);
            }
            Err(err) => {
                warn!("JVM runtime could not start on boot (non-fatal): {err:#}");
                self.seed_default_repo_if_needed().await;
                let _ = self.emit_plugins_loaded().await;
                self.set_boot_state("error", &friendly_startup_error(&err), 0);
            }
        }
    }

    pub async fn seed_default_repo_if_needed(&self) {
        let already_seeded = match self.db.get_meta("default_repo_seeded") {
            Ok(val) => val.is_some(),
            Err(_) => return,
        };
        if already_seeded {
            return;
        }
        if let Ok(list) = self.db.list_repos() {
            if !list.is_empty() {
                let _ = self.db.set_meta("default_repo_seeded", "1");
                return;
            }
        }

        let client = self.http_client();
        let repo = match tokio::time::timeout(
            Duration::from_secs(6),
            RepoManager::fetch_repo(&client, DEFAULT_RAGHAV_REPO_URL),
        )
        .await
        {
            Ok(Ok(fetched)) => fetched,
            _ => fallback_raghav_repo(),
        };

        if self.db.upsert_repo(&repo).is_ok() {
            let _ = self.db.set_meta("default_repo_seeded", "1");
            info!("Seeded default repository '{}'", repo.name);
        }
    }

    pub async fn emit_plugins_loaded(&self) -> Vec<ProviderInfo> {
        let providers = if let Some(bridge) = self.bridge.read().await.as_ref().cloned() {
            bridge.list_providers().await.unwrap_or_default()
        } else {
            Vec::new()
        };
        self.emit_event("plugins-loaded", &providers);
        providers
    }

    pub async fn apply_updated_settings(
        &self,
        prev: &AppSettings,
        next: &AppSettings,
    ) -> anyhow::Result<()> {
        let network_changed = prev.custom_user_agent != next.custom_user_agent
            || prev.http_proxy_url != next.http_proxy_url
            || prev.allow_insecure_ssl != next.allow_insecure_ssl
            || prev.dns_provider != next.dns_provider
            || prev.stream_performance_mode != next.stream_performance_mode;

        if network_changed {
            self.reconfigure_network(next)?;
        }

        let sidecar_changed = network_changed
            || prev.java_path != next.java_path
            || prev.jvm_max_heap_mb != next.jvm_max_heap_mb
            || prev.provider_timeout_secs != next.provider_timeout_secs
            || prev.dns_provider != next.dns_provider;

        if sidecar_changed {
            if let Err(err) = self.start_or_restart_bridge().await {
                warn!("Sidecar restart after settings update failed: {err}");
            }
        }
        Ok(())
    }

    async fn start_bridge_only(&self) -> anyhow::Result<Arc<SidecarBridge>> {
        let existing = { self.bridge.write().await.take() };
        if let Some(old_bridge) = existing {
            let _ = old_bridge.shutdown().await;
        }

        let jar_path = resolve_jar_path()
            .or_else(|| self.resolved_jar_path.try_read().ok().and_then(|g| g.clone()));
        *self.resolved_jar_path.write().await = jar_path.clone();

        let Some(jar_path) = jar_path else {
            let msg = "cs3-runtime-all.jar not found (set CS_RUNTIME_JAR or build cs3-runtime)"
                .to_string();
            *self.last_runtime_error.write().await = Some(msg.clone());
            *self.last_runtime_logs.write().await = vec![msg.clone()];
            anyhow::bail!(msg);
        };

        let settings = self.db.get_settings().unwrap_or_default();
        let config = BridgeConfig::from_settings(&settings);
        let discovered_java = discover_java(config.java_path.as_deref(), None).ok();
        *self.last_java_path.write().await = discovered_java;

        match SidecarBridge::start_with_config(
            jar_path,
            self.paths.data_dir.clone(),
            self.paths.dex_cache_dir.clone(),
            config,
        )
        .await
        {
            Ok(bridge) => {
                let bridge = Arc::new(bridge);
                let mut rx = bridge.subscribe_notifications();
                let events_tx = self.events_tx.clone();
                tokio::spawn(async move {
                    loop {
                        match rx.recv().await {
                            Ok(notif) => {
                                let mapped = match notif.method.as_str() {
                                    "loadLinksProgress" => Some("stream-link-found"),
                                    "homeSectionFound" => Some("home-section-found"),
                                    _ => None,
                                };
                                if let Some(ev_name) = mapped {
                                    let _ = events_tx.send(WebEvent {
                                        event: ev_name.to_string(),
                                        payload: notif.params,
                                    });
                                }
                            }
                            Err(broadcast::error::RecvError::Lagged(_)) => continue,
                            Err(broadcast::error::RecvError::Closed) => break,
                        }
                    }
                });
                *self.last_runtime_error.write().await = None;
                *self.last_runtime_logs.write().await = Vec::new();
                *self.bridge.write().await = Some(Arc::clone(&bridge));
                Ok(bridge)
            }
            Err(err) => {
                let msg = format!("{err:#}");
                *self.last_runtime_error.write().await = Some(msg.clone());
                *self.last_runtime_logs.write().await =
                    msg.lines().map(|l| l.to_string()).collect();
                Err(err)
            }
        }
    }

    pub async fn start_or_restart_bridge(&self) -> anyhow::Result<RuntimeStatus> {
        self.set_boot_state("starting", "Starting JVM extension runtime...", 60);
        match self.start_bridge_only().await {
            Ok(bridge) => {
                self.set_boot_state("loading_plugins", "Loading installed extensions...", 85);
                self.load_enabled_plugins(&bridge).await;
                let _ = self.emit_plugins_loaded().await;
                self.set_boot_state("ready", "Ready", 100);
                Ok(bridge.status().await)
            }
            Err(err) => {
                self.set_boot_state("error", &friendly_startup_error(&err), 0);
                Err(err)
            }
        }
    }

    async fn load_enabled_plugins(&self, bridge: &Arc<SidecarBridge>) {
        let plugins: Vec<InstalledPlugin> = match self.db.list_installed_plugins() {
            Ok(list) => list.into_iter().filter(|p| p.enabled).collect(),
            Err(_) => return,
        };
        if plugins.is_empty() {
            return;
        }

        let preferred_lc = self
            .db
            .get_settings()
            .ok()
            .and_then(|s| s.last_active_provider)
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let mut priority = Vec::new();
        let mut deferred = Vec::new();

        for plugin in plugins {
            let is_preferred = preferred_lc.as_deref().is_some_and(|pref| {
                let internal_lc = plugin.internal_name.to_ascii_lowercase();
                let name_lc = plugin.name.to_ascii_lowercase();
                internal_lc == pref
                    || name_lc == pref
                    || internal_lc.contains(pref)
                    || pref.contains(&internal_lc)
            });
            if is_preferred {
                priority.push(plugin);
            } else {
                deferred.push(plugin);
            }
        }

        if priority.is_empty() && !deferred.is_empty() {
            priority.push(deferred.remove(0));
        }

        for plugin in priority {
            let path = Path::new(&plugin.file_path);
            if path.exists() {
                if let Err(err) = bridge.load_plugin(&plugin.internal_name, path).await {
                    warn!("Failed to load priority plugin '{}': {err}", plugin.internal_name);
                }
            }
        }

        if !deferred.is_empty() {
            let bg_bridge = Arc::clone(bridge);
            let events_tx = self.events_tx.clone();
            tokio::spawn(async move {
                let mut loaded_any = false;
                for plugin in deferred {
                    let path = Path::new(&plugin.file_path);
                    if path.exists() {
                        match bg_bridge.load_plugin(&plugin.internal_name, path).await {
                            Ok(_) => loaded_any = true,
                            Err(err) => warn!(
                                "Failed to load background plugin '{}': {err}",
                                plugin.internal_name
                            ),
                        }
                    }
                }
                if loaded_any {
                    if let Ok(providers) = bg_bridge.list_providers().await {
                        if let Ok(payload) = serde_json::to_value(&providers) {
                            let _ = events_tx.send(WebEvent {
                                event: "plugins-loaded".to_string(),
                                payload,
                            });
                        }
                    }
                }
            });
        }
    }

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

    pub async fn runtime_status(&self) -> RuntimeStatus {
        if let Some(bridge) = self.bridge.read().await.as_ref() {
            return bridge.status().await;
        }
        RuntimeStatus {
            running: false,
            java_path: self
                .last_java_path
                .read()
                .await
                .as_ref()
                .map(|p| p.to_string_lossy().into_owned()),
            java_version: None,
            jar_path: self
                .resolved_jar_path
                .read()
                .await
                .as_ref()
                .map(|p| p.to_string_lossy().into_owned()),
            loaded_plugins: 0,
            provider_count: 0,
            last_error: self.last_runtime_error.read().await.clone(),
        }
    }

    pub async fn shutdown(&self) {
        let bridge = self.bridge.write().await.take();
        if let Some(bridge) = bridge {
            let _ = bridge.shutdown().await;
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

    let doh = DohProvider::from_str_lossy(&settings.dns_provider);
    if doh != DohProvider::System {
        builder = builder.dns_resolver(Arc::new(DohResolver::new(doh)));
    }

    if let Some(proxy_url) = settings
        .http_proxy_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        builder = builder.proxy(reqwest::Proxy::all(proxy_url)?);
    }

    if settings.allow_insecure_ssl {
        builder = builder.danger_accept_invalid_certs(true);
    }

    Ok(builder.build()?)
}

fn resolve_jar_path() -> Option<PathBuf> {
    if let Ok(env_path) = std::env::var("CS_RUNTIME_JAR") {
        let p = PathBuf::from(env_path.trim());
        if p.is_file() {
            return Some(p);
        }
    }

    let mut candidates = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("cs3-runtime-all.jar"));
            candidates.push(dir.join("runtime").join("cs3-runtime-all.jar"));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("cs3-runtime-all.jar"));
        candidates.push(cwd.join("cs3-runtime/build/libs/cs3-runtime-all.jar"));
    }
    candidates.push(PathBuf::from("/opt/cloudstream-web/cs3-runtime-all.jar"));

    candidates.into_iter().find(|p| p.is_file())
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

fn friendly_startup_error(err: &anyhow::Error) -> String {
    let raw = format!("{err:#}").to_ascii_lowercase();
    if raw.contains("cs3-runtime-all.jar") && raw.contains("not found") {
        return "cs3-runtime-all.jar could not be located on the server.".to_string();
    }
    if raw.contains("java") && (raw.contains("not found") || raw.contains("does not exist")) {
        return "Java runtime not found on the server. Install OpenJDK 17+ or set javaPath in Settings."
            .to_string();
    }
    format!("Extension runtime error: {err:#}")
}
