use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::extract::{Path as AxumPath, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use cs_core::models::{
    AppSettings, LibraryItem, SitePlugin, WatchProgress,
};
use cs_core::repo::RepoManager;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::task::JoinSet;
use tracing::warn;

use crate::metadata;
use crate::state::WebAppState;

fn err_str(e: impl std::fmt::Display) -> String {
    format!("{e:#}")
}

fn parse_args<T: for<'de> Deserialize<'de>>(val: Value) -> Result<T, String> {
    serde_json::from_value(val).map_err(|e| format!("Invalid RPC arguments: {e}"))
}

fn resolve_download_dir(settings: &AppSettings, default_dir: &Path) -> PathBuf {
    if settings.download_dir.trim().is_empty() {
        default_dir.to_path_buf()
    } else {
        PathBuf::from(settings.download_dir.trim())
    }
}

fn derive_ws_origin(headers: &HeaderMap, port: u16) -> String {
    let proto = headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().eq_ignore_ascii_case("https"))
        .unwrap_or(false);
    let scheme = if proto { "wss" } else { "ws" };
    let host = headers
        .get("x-forwarded-host")
        .or_else(|| headers.get("host"))
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("127.0.0.1:{port}"));
    format!("{scheme}://{host}")
}

pub async fn rpc_handler(
    State(state): State<Arc<WebAppState>>,
    AxumPath(cmd): AxumPath<String>,
    headers: HeaderMap,
    body: Option<Json<Value>>,
) -> Response {
    let args = body.map(|Json(v)| v).unwrap_or_else(|| json!({}));
    match dispatch_rpc(&state, &cmd, args, &headers).await {
        Ok(val) => (StatusCode::OK, Json(val)).into_response(),
        Err(msg) => (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response(),
    }
}

async fn dispatch_rpc(
    state: &Arc<WebAppState>,
    cmd: &str,
    args: Value,
    headers: &HeaderMap,
) -> Result<Value, String> {
    match cmd {
        // Runtime commands
        "get_runtime_boot_state" => serde_json::to_value(state.get_boot_state()).map_err(err_str),
        "get_runtime_status" => {
            serde_json::to_value(state.runtime_status().await).map_err(err_str)
        }
        "restart_runtime" => {
            let status = match state.start_or_restart_bridge().await {
                Ok(s) => s,
                Err(_) => {
                    let _ = state.emit_plugins_loaded().await;
                    state.runtime_status().await
                }
            };
            serde_json::to_value(status).map_err(err_str)
        }
        "get_runtime_logs" => {
            let logs = if let Some(bridge) = state.bridge.read().await.as_ref() {
                bridge.get_logs().await
            } else {
                let captured = state.last_runtime_logs.read().await.clone();
                if !captured.is_empty() {
                    captured
                } else if let Some(err) = state.last_runtime_error.read().await.as_ref() {
                    vec![format!("[runtime error] {err}")]
                } else {
                    Vec::new()
                }
            };
            serde_json::to_value(logs).map_err(err_str)
        }

        // Repository & Plugin commands
        "list_repos" => {
            let repos = state.db.list_repos().map_err(err_str)?;
            serde_json::to_value(repos).map_err(err_str)
        }
        "add_repo" => {
            #[derive(Deserialize)]
            struct Args {
                url: String,
            }
            let a: Args = parse_args(args)?;
            let client = state.http_client();
            let repo = RepoManager::fetch_repo(&client, a.url.trim())
                .await
                .map_err(err_str)?;
            state.db.upsert_repo(&repo).map_err(err_str)?;
            serde_json::to_value(repo).map_err(err_str)
        }
        "remove_repo" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                repo_id: String,
            }
            let a: Args = parse_args(args)?;
            state.db.delete_repo(&a.repo_id).map_err(err_str)?;
            Ok(Value::Null)
        }
        "fetch_repo_plugins" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                repo_url: String,
            }
            let a: Args = parse_args(args)?;
            let client = state.http_client();
            let plugins = RepoManager::fetch_repo_plugins(&client, a.repo_url.trim())
                .await
                .map_err(err_str)?;
            serde_json::to_value(plugins).map_err(err_str)
        }
        "preview_repo" => {
            #[derive(Deserialize)]
            struct Args {
                url: String,
            }
            let a: Args = parse_args(args)?;
            let existing = state.db.list_repos().map_err(err_str)?;
            let client = state.http_client();
            let preview = RepoManager::preview_repo(&client, a.url.trim(), &existing)
                .await
                .map_err(err_str)?;
            serde_json::to_value(preview).map_err(err_str)
        }
        "fetch_suggested_repos" => {
            let client = state.http_client();
            let repos = RepoManager::fetch_suggested_repos(&client).await;
            serde_json::to_value(repos).map_err(err_str)
        }
        "list_installed_plugins" => {
            let plugins = state.db.list_installed_plugins().map_err(err_str)?;
            serde_json::to_value(plugins).map_err(err_str)
        }
        "install_plugin" => {
            #[derive(Deserialize)]
            struct Args {
                plugin: SitePlugin,
            }
            let a: Args = parse_args(args)?;
            let client = state.http_client();
            let installed =
                RepoManager::download_plugin_cs3(&client, &a.plugin, &state.paths.plugins_dir)
                    .await
                    .map_err(err_str)?;
            state
                .db
                .upsert_installed_plugin(&installed)
                .map_err(err_str)?;

            if installed.enabled {
                if state.bridge.read().await.is_none() {
                    state.start_or_restart_bridge().await.map_err(err_str)?;
                }
                if let Some(bridge) = state.bridge.read().await.as_ref() {
                    bridge
                        .load_plugin(&installed.internal_name, Path::new(&installed.file_path))
                        .await
                        .map_err(err_str)?;
                }
            }
            let _ = state.emit_plugins_loaded().await;
            serde_json::to_value(installed).map_err(err_str)
        }
        "toggle_plugin" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                internal_name: String,
                enabled: bool,
            }
            let a: Args = parse_args(args)?;
            let plugin = state
                .db
                .set_plugin_enabled(&a.internal_name, a.enabled)
                .map_err(err_str)?;
            if let Some(bridge) = state.bridge.read().await.as_ref() {
                if a.enabled {
                    bridge
                        .load_plugin(&plugin.internal_name, Path::new(&plugin.file_path))
                        .await
                        .map_err(err_str)?;
                } else {
                    bridge
                        .unload_plugin(&plugin.internal_name)
                        .await
                        .map_err(err_str)?;
                }
            }
            let _ = state.emit_plugins_loaded().await;
            serde_json::to_value(plugin).map_err(err_str)
        }
        "uninstall_plugin" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                internal_name: String,
            }
            let a: Args = parse_args(args)?;
            let plugins = state.db.list_installed_plugins().map_err(err_str)?;
            let existing = plugins
                .into_iter()
                .find(|p| p.internal_name == a.internal_name);
            if let Some(bridge) = state.bridge.read().await.as_ref() {
                let _ = bridge.unload_plugin(&a.internal_name).await;
            }
            if let Some(plugin) = existing {
                let file = Path::new(&plugin.file_path);
                if file.exists() {
                    let _ = std::fs::remove_file(file);
                }
            }
            state
                .db
                .delete_installed_plugin(&a.internal_name)
                .map_err(err_str)?;
            let _ = state.emit_plugins_loaded().await;
            Ok(Value::Null)
        }
        "check_plugin_updates" => {
            let installed = state.db.list_installed_plugins().map_err(err_str)?;
            if installed.is_empty() {
                return Ok(json!([]));
            }
            let repos = state.db.list_repos().map_err(err_str)?;
            let installed_versions: HashMap<String, i64> = installed
                .into_iter()
                .map(|p| (p.internal_name, p.version))
                .collect();
            let client = state.http_client();
            let mut updates = Vec::new();
            for repo in repos.into_iter().filter(|r| r.enabled) {
                match RepoManager::fetch_repo_plugins(&client, &repo.url).await {
                    Ok(remote_plugins) => {
                        for remote in remote_plugins {
                            if let Some(&local_ver) = installed_versions.get(&remote.internal_name)
                            {
                                if remote.version > local_ver {
                                    updates.push(remote);
                                }
                            }
                        }
                    }
                    Err(err) => warn!("Failed to check updates from '{}': {err}", repo.url),
                }
            }
            serde_json::to_value(updates).map_err(err_str)
        }
        "get_plugin_settings" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                plugin_id: String,
            }
            let a: Args = parse_args(args)?;
            let bridge = state.require_bridge().await?;
            let ps = bridge
                .get_plugin_settings(&a.plugin_id)
                .await
                .map_err(err_str)?;
            serde_json::to_value(ps).map_err(err_str)
        }
        "save_plugin_settings" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                plugin_id: String,
                domain_overrides: HashMap<String, String>,
                entries: HashMap<String, String>,
            }
            let a: Args = parse_args(args)?;
            let bridge = state.require_bridge().await?;
            let updated = bridge
                .save_plugin_settings(&a.plugin_id, a.domain_overrides, a.entries)
                .await
                .map_err(err_str)?;
            let _ = state.emit_plugins_loaded().await;
            serde_json::to_value(updated).map_err(err_str)
        }

        // Provider content commands
        "list_providers" => {
            let Some(bridge) = state.bridge.read().await.as_ref().cloned() else {
                return Ok(json!([]));
            };
            let providers = bridge.list_providers().await.map_err(err_str)?;
            serde_json::to_value(providers).map_err(err_str)
        }
        "refresh_providers" => {
            if state.bridge.read().await.is_none() {
                state.start_or_restart_bridge().await.map_err(err_str)?;
            }
            let bridge = state.require_bridge().await?;
            let providers = bridge.list_providers().await.map_err(err_str)?;
            state.emit_event("plugins-loaded", &providers);
            serde_json::to_value(providers).map_err(err_str)
        }
        "get_home_page" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                api_name: String,
                #[serde(default = "default_page")]
                page: u32,
                request_id: Option<String>,
            }
            let a: Args = parse_args(args)?;
            let bridge = state.require_bridge().await?;
            let resp = bridge
                .get_main_page_with_request(&a.api_name, a.page, a.request_id.as_deref())
                .await
                .map_err(err_str)?;
            serde_json::to_value(resp).map_err(err_str)
        }
        "search_provider" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                api_name: String,
                query: String,
                #[serde(default = "default_page")]
                page: u32,
            }
            let a: Args = parse_args(args)?;
            let bridge = state.require_bridge().await?;
            let items = bridge
                .search(&a.api_name, &a.query, a.page)
                .await
                .map_err(err_str)?;
            serde_json::to_value(items).map_err(err_str)
        }
        "search_all_providers" => {
            #[derive(Deserialize)]
            struct Args {
                query: String,
            }
            let a: Args = parse_args(args)?;
            let bridge = state.require_bridge().await?;
            let providers = bridge.list_providers().await.map_err(err_str)?;
            let mut set = JoinSet::new();
            for provider in providers {
                let b = Arc::clone(&bridge);
                let q = a.query.clone();
                set.spawn(async move {
                    let res = if provider.has_quick_search {
                        b.quick_search(&provider.name, &q).await
                    } else {
                        b.search(&provider.name, &q, 1).await
                    };
                    (provider.name, res)
                });
            }
            let mut results = Vec::new();
            while let Some(joined) = set.join_next().await {
                match joined {
                    Ok((_name, Ok(items))) => results.extend(items),
                    Ok((name, Err(err))) => warn!("Provider '{name}' failed search: {err}"),
                    Err(err) => warn!("Search task join error: {err}"),
                }
            }
            serde_json::to_value(results).map_err(err_str)
        }
        "get_media_details" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                api_name: String,
                url: String,
            }
            let a: Args = parse_args(args)?;
            let bridge = state.require_bridge().await?;
            let details = bridge.load(&a.api_name, &a.url).await.map_err(err_str)?;
            serde_json::to_value(details).map_err(err_str)
        }
        "get_stream_links" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                api_name: String,
                data: String,
                stream_id: Option<String>,
            }
            let a: Args = parse_args(args)?;
            let bridge = state.require_bridge().await?;
            let res = bridge
                .load_links_streaming(&a.api_name, &a.data, a.stream_id.as_deref())
                .await
                .map_err(err_str)?;
            serde_json::to_value(res).map_err(err_str)
        }

        // Stream proxy & Watch Together commands
        "create_stream_session" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                url: String,
                referer: Option<String>,
                headers: Option<HashMap<String, String>>,
                link_type: Option<String>,
            }
            let a: Args = parse_args(args)?;
            let proxied = state.proxy.register_stream_with_kind(
                a.url,
                a.referer,
                a.headers.unwrap_or_default(),
                a.link_type.as_deref(),
            );
            Ok(Value::String(proxied))
        }
        "get_cast_stream_url" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                url: String,
                referer: Option<String>,
                headers: Option<HashMap<String, String>>,
                link_type: Option<String>,
            }
            let a: Args = parse_args(args)?;
            let proxied = state.proxy.register_stream_with_kind(
                a.url,
                a.referer,
                a.headers.unwrap_or_default(),
                a.link_type.as_deref(),
            );
            let proto = headers
                .get("x-forwarded-proto")
                .and_then(|v| v.to_str().ok())
                .filter(|s| !s.is_empty())
                .unwrap_or("http");
            let host = headers
                .get("x-forwarded-host")
                .or_else(|| headers.get("host"))
                .and_then(|v| v.to_str().ok())
                .filter(|s| !s.is_empty());
            let full = match host {
                Some(h) => format!("{proto}://{h}{proxied}"),
                None => proxied,
            };
            Ok(Value::String(full))
        }
        "start_watch_together_host" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                room_code: Option<String>,
            }
            let a: Args = parse_args(args)?;
            let ws_origin = derive_ws_origin(headers, state.listen_port);
            let info = state
                .proxy
                .embedded_watch_together_info(a.room_code, &ws_origin, state.listen_port);
            serde_json::to_value(info).map_err(err_str)
        }
        "probe_stream_tracks" => {
            #[derive(Deserialize)]
            struct Args {
                url: String,
                referer: Option<String>,
                headers: Option<HashMap<String, String>>,
            }
            let a: Args = parse_args(args)?;
            let info = state
                .proxy
                .probe_url_tracks(&a.url, a.referer.as_deref(), &a.headers.unwrap_or_default())
                .await;
            serde_json::to_value(info).map_err(err_str)
        }
        "create_subtitle_url" => {
            #[derive(Deserialize)]
            struct Args {
                url: String,
                headers: Option<HashMap<String, String>>,
            }
            let a: Args = parse_args(args)?;
            let url = state
                .proxy
                .register_subtitle(a.url, a.headers.unwrap_or_default());
            Ok(Value::String(url))
        }
        "get_proxy_base_url" => Ok(Value::String(state.proxy.base_url())),
        "create_image_proxy_url" => {
            #[derive(Deserialize)]
            struct Args {
                url: String,
                referer: Option<String>,
            }
            let a: Args = parse_args(args)?;
            Ok(Value::String(
                state.proxy.image_proxy_url(&a.url, a.referer.as_deref()),
            ))
        }

        // Metadata enrichment & skip segments
        "enrich_media_metadata" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                title: String,
                year: Option<i32>,
                tv_type: Option<String>,
                existing_actors: Option<Vec<String>>,
                imdb_id: Option<String>,
            }
            let a: Args = parse_args(args)?;
            let client = state.http_client();
            let actors = a.existing_actors.unwrap_or_default();
            let enriched = metadata::enrich_media_metadata_cached(
                &client,
                &state.metadata_cache,
                &a.title,
                a.year,
                a.tv_type.as_deref(),
                &actors,
                a.imdb_id.as_deref(),
            )
            .await;
            serde_json::to_value(enriched).map_err(err_str)
        }
        "get_actor_bio" => {
            #[derive(Deserialize)]
            struct Args {
                name: String,
            }
            let a: Args = parse_args(args)?;
            let client = state.http_client();
            let bio = metadata::get_actor_bio_cached(&client, &state.metadata_cache, &a.name)
                .await?;
            serde_json::to_value(bio).map_err(err_str)
        }
        "get_skip_segments" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                title: String,
                tv_type: Option<String>,
                season: Option<i32>,
                episode: Option<i32>,
                duration_secs: Option<f64>,
                imdb_id: Option<String>,
                mal_id: Option<i64>,
            }
            let a: Args = parse_args(args)?;
            let client = state.http_client();
            let segs = metadata::get_skip_segments_cached(
                &client,
                &state.metadata_cache,
                &a.title,
                a.tv_type.as_deref(),
                a.season,
                a.episode,
                a.duration_secs,
                a.imdb_id.as_deref(),
                a.mal_id,
            )
            .await;
            serde_json::to_value(segs).map_err(err_str)
        }

        // Library & Watch History
        "list_library" => {
            let items = state.db.list_library().map_err(err_str)?;
            serde_json::to_value(items).map_err(err_str)
        }
        "upsert_library_item" => {
            #[derive(Deserialize)]
            struct Args {
                item: LibraryItem,
            }
            let a: Args = parse_args(args)?;
            state.db.upsert_library_item(&a.item).map_err(err_str)?;
            serde_json::to_value(a.item).map_err(err_str)
        }
        "remove_library_item" => {
            #[derive(Deserialize)]
            struct Args {
                id: String,
            }
            let a: Args = parse_args(args)?;
            state.db.delete_library_item(&a.id).map_err(err_str)?;
            Ok(Value::Null)
        }
        "list_watch_history" => {
            let list = state.db.list_watch_history().map_err(err_str)?;
            serde_json::to_value(list).map_err(err_str)
        }
        "save_watch_progress" => {
            #[derive(Deserialize)]
            struct Args {
                progress: WatchProgress,
            }
            let a: Args = parse_args(args)?;
            state
                .db
                .upsert_watch_progress(&a.progress)
                .map_err(err_str)?;
            serde_json::to_value(a.progress).map_err(err_str)
        }
        "clear_watch_history" => {
            state.db.clear_watch_history().map_err(err_str)?;
            Ok(Value::Null)
        }

        // Downloads
        "list_downloads" => {
            let list = state.db.list_downloads().map_err(err_str)?;
            serde_json::to_value(list).map_err(err_str)
        }
        "start_download" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Args {
                title: String,
                episode_name: Option<String>,
                url: String,
                headers: Option<HashMap<String, String>>,
                referer: Option<String>,
            }
            let a: Args = parse_args(args)?;
            let settings = state.db.get_settings().unwrap_or_default();
            let download_dir = resolve_download_dir(&settings, &state.paths.downloads_dir);
            std::fs::create_dir_all(&download_dir).map_err(err_str)?;
            let task = state
                .downloads
                .start_download(
                    a.title,
                    a.episode_name,
                    a.url,
                    &download_dir,
                    a.headers,
                    a.referer,
                )
                .await
                .map_err(err_str)?;
            serde_json::to_value(task).map_err(err_str)
        }
        "cancel_download" => {
            #[derive(Deserialize)]
            struct Args {
                id: String,
            }
            let a: Args = parse_args(args)?;
            state.downloads.cancel_download(&a.id).map_err(err_str)?;
            Ok(Value::Null)
        }
        "delete_download" => {
            #[derive(Deserialize)]
            struct Args {
                id: String,
            }
            let a: Args = parse_args(args)?;
            let _ = state.downloads.cancel_download(&a.id);
            if let Ok(tasks) = state.db.list_downloads() {
                if let Some(task) = tasks.into_iter().find(|t| t.id == a.id) {
                    let p = Path::new(&task.output_path);
                    if p.exists() {
                        let _ = std::fs::remove_file(p);
                    }
                }
            }
            state.db.delete_download(&a.id).map_err(err_str)?;
            Ok(Value::Null)
        }

        // Settings & Storage
        "get_settings" => {
            let mut settings = state.db.get_settings().map_err(err_str)?;
            if settings.download_dir.trim().is_empty() {
                settings.download_dir = state.paths.downloads_dir.to_string_lossy().into_owned();
            }
            serde_json::to_value(settings).map_err(err_str)
        }
        "save_settings" => {
            #[derive(Deserialize)]
            struct Args {
                settings: AppSettings,
            }
            let mut a: Args = parse_args(args)?;
            if a.settings.download_dir.trim().is_empty() {
                a.settings.download_dir =
                    state.paths.downloads_dir.to_string_lossy().into_owned();
            }
            let prev = state.db.get_settings().unwrap_or_default();
            state.db.save_settings(&a.settings).map_err(err_str)?;
            state
                .apply_updated_settings(&prev, &a.settings)
                .await
                .map_err(err_str)?;
            serde_json::to_value(a.settings).map_err(err_str)
        }
        "get_storage_stats" => {
            let settings = state.db.get_settings().unwrap_or_default();
            let download_dir = resolve_download_dir(&settings, &state.paths.downloads_dir);
            let paths = state.paths.clone();
            let stats = tokio::task::spawn_blocking(move || {
                cs_core::paths::compute_storage_stats(&paths, &download_dir)
            })
            .await
            .map_err(err_str)?;
            serde_json::to_value(stats).map_err(err_str)
        }
        "clear_dex_cache" => {
            let paths = state.paths.clone();
            let freed = tokio::task::spawn_blocking(move || cs_core::paths::clear_dex_cache(&paths))
                .await
                .map_err(err_str)?
                .map_err(err_str)?;
            serde_json::to_value(freed).map_err(err_str)
        }
        "get_app_version" => Ok(Value::String(format!(
            "{}-web",
            env!("CARGO_PKG_VERSION")
        ))),

        // Desktop-only graceful stubs
        "detect_external_players" => Ok(json!([])),
        "native_player_available" => Ok(json!({
            "available": false,
            "path": null,
            "backend": "web-hls"
        })),
        "native_player_close" | "take_pending_deep_link" | "open_downloads_folder" => {
            Ok(Value::Null)
        }
        "check_app_update" => Ok(json!({
            "updateAvailable": false,
            "currentVersion": env!("CARGO_PKG_VERSION"),
            "latestVersion": env!("CARGO_PKG_VERSION"),
            "releaseName": null,
            "releaseNotes": null,
            "publishedAt": null,
            "htmlUrl": null,
            "downloadUrl": null,
            "assetName": null
        })),

        other => Err(format!("Unsupported web RPC command: {other}")),
    }
}

fn default_page() -> u32 {
    1
}
