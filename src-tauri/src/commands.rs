use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use cs_core::models::{
    AppSettings, DetectedPlayer, DownloadTask, HomePageResponse, InstalledPlugin, LibraryItem,
    LoadLinksResult, MediaDetails, ProviderInfo, RepositoryConfig, RuntimeStatus, SearchItem,
    SitePlugin, WatchProgress,
};
use cs_core::repo::RepoManager;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;
use tokio::task::JoinSet;
use tracing::warn;

use crate::player;
use crate::state::AppState;

fn err_str(e: impl std::fmt::Display) -> String {
    format!("{e:#}")
}

#[tauri::command]
pub async fn get_runtime_status(state: State<'_, AppState>) -> Result<RuntimeStatus, String> {
    Ok(state.runtime_status().await)
}

#[tauri::command]
pub async fn restart_runtime(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<RuntimeStatus, String> {
    match state.start_or_restart_bridge(Some(&app)).await {
        Ok(status) => Ok(status),
        Err(_) => Ok(state.runtime_status().await),
    }
}

#[tauri::command]
pub async fn get_runtime_logs(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    if let Some(bridge) = state.bridge.read().await.as_ref() {
        return Ok(bridge.get_logs().await);
    }
    if let Some(err) = state.last_runtime_error.read().await.as_ref() {
        return Ok(vec![format!("[runtime error] {err}")]);
    }
    Ok(Vec::new())
}

#[tauri::command]
pub async fn list_repos(state: State<'_, AppState>) -> Result<Vec<RepositoryConfig>, String> {
    state.db.list_repos().map_err(err_str)
}

#[tauri::command]
pub async fn add_repo(
    state: State<'_, AppState>,
    url: String,
) -> Result<RepositoryConfig, String> {
    let repo = RepoManager::fetch_repo(&state.http_client, url.trim())
        .await
        .map_err(err_str)?;
    state.db.upsert_repo(&repo).map_err(err_str)?;
    Ok(repo)
}

#[tauri::command]
pub async fn remove_repo(state: State<'_, AppState>, repo_id: String) -> Result<(), String> {
    state.db.delete_repo(&repo_id).map_err(err_str)
}

#[tauri::command]
pub async fn fetch_repo_plugins(
    state: State<'_, AppState>,
    repo_url: String,
) -> Result<Vec<SitePlugin>, String> {
    RepoManager::fetch_repo_plugins(&state.http_client, repo_url.trim())
        .await
        .map_err(err_str)
}

#[tauri::command]
pub async fn list_installed_plugins(
    state: State<'_, AppState>,
) -> Result<Vec<InstalledPlugin>, String> {
    state.db.list_installed_plugins().map_err(err_str)
}

#[tauri::command]
pub async fn install_plugin(
    state: State<'_, AppState>,
    plugin: SitePlugin,
) -> Result<InstalledPlugin, String> {
    let installed =
        RepoManager::download_plugin_cs3(&state.http_client, &plugin, &state.paths.plugins_dir)
            .await
            .map_err(err_str)?;

    state
        .db
        .upsert_installed_plugin(&installed)
        .map_err(err_str)?;

    if installed.enabled {
        if let Some(bridge) = state.bridge.read().await.as_ref() {
            if let Err(err) = bridge
                .load_plugin(&installed.internal_name, Path::new(&installed.file_path))
                .await
            {
                warn!(
                    "Plugin '{}' installed on disk but failed to load into JVM runtime: {err}",
                    installed.internal_name
                );
            }
        }
    }

    Ok(installed)
}

#[tauri::command]
pub async fn import_local_cs3(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<InstalledPlugin, String> {
    let installed =
        RepoManager::import_local_cs3(Path::new(&file_path), &state.paths.plugins_dir)
            .map_err(err_str)?;

    state
        .db
        .upsert_installed_plugin(&installed)
        .map_err(err_str)?;

    if installed.enabled {
        if let Some(bridge) = state.bridge.read().await.as_ref() {
            bridge
                .load_plugin(&installed.internal_name, Path::new(&installed.file_path))
                .await
                .map_err(err_str)?;
        }
    }

    Ok(installed)
}

#[tauri::command]
pub async fn toggle_plugin(
    state: State<'_, AppState>,
    internal_name: String,
    enabled: bool,
) -> Result<InstalledPlugin, String> {
    let plugin = state
        .db
        .set_plugin_enabled(&internal_name, enabled)
        .map_err(err_str)?;

    if let Some(bridge) = state.bridge.read().await.as_ref() {
        if enabled {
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

    Ok(plugin)
}

#[tauri::command]
pub async fn uninstall_plugin(
    state: State<'_, AppState>,
    internal_name: String,
) -> Result<(), String> {
    let plugins = state.db.list_installed_plugins().map_err(err_str)?;
    let existing = plugins.into_iter().find(|p| p.internal_name == internal_name);

    if let Some(bridge) = state.bridge.read().await.as_ref() {
        let _ = bridge.unload_plugin(&internal_name).await;
    }

    if let Some(plugin) = existing {
        let file = Path::new(&plugin.file_path);
        if file.exists() {
            let _ = std::fs::remove_file(file);
        }
    }

    state
        .db
        .delete_installed_plugin(&internal_name)
        .map_err(err_str)
}

#[tauri::command]
pub async fn check_plugin_updates(state: State<'_, AppState>) -> Result<Vec<SitePlugin>, String> {
    let installed = state.db.list_installed_plugins().map_err(err_str)?;
    if installed.is_empty() {
        return Ok(Vec::new());
    }

    let repos = state.db.list_repos().map_err(err_str)?;
    let installed_versions: HashMap<String, i64> = installed
        .into_iter()
        .map(|p| (p.internal_name, p.version))
        .collect();

    let mut updates = Vec::new();
    for repo in repos.into_iter().filter(|r| r.enabled) {
        match RepoManager::fetch_repo_plugins(&state.http_client, &repo.url).await {
            Ok(remote_plugins) => {
                for remote in remote_plugins {
                    if let Some(&local_ver) = installed_versions.get(&remote.internal_name) {
                        if remote.version > local_ver {
                            updates.push(remote);
                        }
                    }
                }
            }
            Err(err) => {
                warn!("Failed to check updates from repo '{}': {err}", repo.url);
            }
        }
    }

    Ok(updates)
}

#[tauri::command]
pub async fn list_providers(state: State<'_, AppState>) -> Result<Vec<ProviderInfo>, String> {
    let Some(bridge) = state.bridge.read().await.as_ref().cloned() else {
        return Ok(Vec::new());
    };
    bridge.list_providers().await.map_err(err_str)
}

#[tauri::command]
pub async fn get_home_page(
    state: State<'_, AppState>,
    api_name: String,
    page: u32,
) -> Result<HomePageResponse, String> {
    let bridge = state.require_bridge().await?;
    bridge.get_main_page(&api_name, page).await.map_err(err_str)
}

#[tauri::command]
pub async fn search_provider(
    state: State<'_, AppState>,
    api_name: String,
    query: String,
    page: u32,
) -> Result<Vec<SearchItem>, String> {
    let bridge = state.require_bridge().await?;
    bridge.search(&api_name, &query, page).await.map_err(err_str)
}

#[tauri::command]
pub async fn search_all_providers(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<SearchItem>, String> {
    let bridge = state.require_bridge().await?;
    let providers = bridge.list_providers().await.map_err(err_str)?;

    let mut set = JoinSet::new();
    for provider in providers {
        let b = Arc::clone(&bridge);
        let q = query.clone();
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
            Ok((name, Err(err))) => warn!("Provider '{name}' failed during global search: {err}"),
            Err(err) => warn!("Search task join error: {err}"),
        }
    }

    Ok(results)
}

#[tauri::command]
pub async fn get_media_details(
    state: State<'_, AppState>,
    api_name: String,
    url: String,
) -> Result<MediaDetails, String> {
    let bridge = state.require_bridge().await?;
    bridge.load(&api_name, &url).await.map_err(err_str)
}

#[tauri::command]
pub async fn get_stream_links(
    state: State<'_, AppState>,
    api_name: String,
    data: String,
) -> Result<LoadLinksResult, String> {
    let bridge = state.require_bridge().await?;
    bridge.load_links(&api_name, &data).await.map_err(err_str)
}

#[tauri::command]
pub async fn create_stream_session(
    state: State<'_, AppState>,
    url: String,
    referer: Option<String>,
    headers: Option<HashMap<String, String>>,
    link_type: Option<String>,
) -> Result<String, String> {
    Ok(state.proxy.register_stream_with_kind(
        url,
        referer,
        headers.unwrap_or_default(),
        link_type.as_deref(),
    ))
}

#[tauri::command]
pub async fn create_subtitle_url(
    state: State<'_, AppState>,
    url: String,
    headers: Option<HashMap<String, String>>,
) -> Result<String, String> {
    Ok(state
        .proxy
        .register_subtitle(url, headers.unwrap_or_default()))
}

#[tauri::command]
pub async fn create_image_proxy_url(
    state: State<'_, AppState>,
    url: String,
    referer: Option<String>,
) -> Result<String, String> {
    Ok(state.proxy.image_proxy_url(&url, referer.as_deref()))
}

#[tauri::command]
pub async fn detect_external_players() -> Result<Vec<DetectedPlayer>, String> {
    tokio::task::spawn_blocking(player::detect_external_players)
        .await
        .map_err(err_str)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn launch_external_player(
    state: State<'_, AppState>,
    player_id: String,
    url: String,
    referer: Option<String>,
    headers: Option<HashMap<String, String>>,
    subtitle_url: Option<String>,
    title: Option<String>,
    start_secs: Option<f64>,
    progress_context: Option<WatchProgress>,
) -> Result<(), String> {
    let settings = state.db.get_settings().unwrap_or_default();
    let custom_path = settings.custom_player_path.clone();
    let db = Arc::clone(&state.db);

    let handle = tokio::task::spawn_blocking(move || {
        player::launch_external_player(
            db,
            &player_id,
            custom_path.as_deref(),
            &url,
            referer.as_deref(),
            headers.as_ref(),
            subtitle_url.as_deref(),
            title.as_deref(),
            start_secs,
            progress_context,
        )
    })
    .await
    .map_err(err_str)?
    .map_err(err_str)?;

    if let Some(ipc_task) = handle {
        state.set_mpv_ipc_task(ipc_task).await;
    }

    Ok(())
}

#[tauri::command]
pub async fn list_library(state: State<'_, AppState>) -> Result<Vec<LibraryItem>, String> {
    state.db.list_library().map_err(err_str)
}

#[tauri::command]
pub async fn upsert_library_item(
    state: State<'_, AppState>,
    item: LibraryItem,
) -> Result<LibraryItem, String> {
    state.db.upsert_library_item(&item).map_err(err_str)?;
    Ok(item)
}

#[tauri::command]
pub async fn remove_library_item(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_library_item(&id).map_err(err_str)
}

#[tauri::command]
pub async fn list_watch_history(state: State<'_, AppState>) -> Result<Vec<WatchProgress>, String> {
    state.db.list_watch_history().map_err(err_str)
}

#[tauri::command]
pub async fn save_watch_progress(
    state: State<'_, AppState>,
    progress: WatchProgress,
) -> Result<WatchProgress, String> {
    state
        .db
        .upsert_watch_progress(&progress)
        .map_err(err_str)?;
    Ok(progress)
}

#[tauri::command]
pub async fn clear_watch_history(state: State<'_, AppState>) -> Result<(), String> {
    state.db.clear_watch_history().map_err(err_str)
}

#[tauri::command]
pub async fn list_downloads(state: State<'_, AppState>) -> Result<Vec<DownloadTask>, String> {
    state.db.list_downloads().map_err(err_str)
}

#[tauri::command]
pub async fn start_download(
    state: State<'_, AppState>,
    title: String,
    episode_name: Option<String>,
    url: String,
    headers: Option<HashMap<String, String>>,
    referer: Option<String>,
) -> Result<DownloadTask, String> {
    let settings = state.db.get_settings().unwrap_or_default();
    let download_dir = if settings.download_dir.trim().is_empty() {
        state.paths.downloads_dir.clone()
    } else {
        PathBuf::from(settings.download_dir.trim())
    };

    std::fs::create_dir_all(&download_dir).map_err(err_str)?;

    state
        .downloads
        .start_download(
            title,
            episode_name,
            url,
            &download_dir,
            headers,
            referer,
        )
        .await
        .map_err(err_str)
}

#[tauri::command]
pub async fn cancel_download(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.downloads.cancel_download(&id).map_err(err_str)
}

#[tauri::command]
pub async fn delete_download(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let _ = state.downloads.cancel_download(&id);
    if let Ok(tasks) = state.db.list_downloads() {
        if let Some(task) = tasks.into_iter().find(|t| t.id == id) {
            let p = Path::new(&task.output_path);
            if p.exists() {
                let _ = std::fs::remove_file(p);
            }
        }
    }
    state.db.delete_download(&id).map_err(err_str)
}

#[tauri::command]
pub async fn open_downloads_folder(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let settings = state.db.get_settings().unwrap_or_default();
    let download_dir = if settings.download_dir.trim().is_empty() {
        state.paths.downloads_dir.clone()
    } else {
        PathBuf::from(settings.download_dir.trim())
    };
    std::fs::create_dir_all(&download_dir).map_err(err_str)?;

    app.opener()
        .open_path(download_dir.to_string_lossy().into_owned(), None::<&str>)
        .map_err(err_str)
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    let mut settings = state.db.get_settings().map_err(err_str)?;
    if settings.download_dir.trim().is_empty() {
        settings.download_dir = state.paths.downloads_dir.to_string_lossy().into_owned();
    }
    Ok(settings)
}

#[tauri::command]
pub async fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    mut settings: AppSettings,
) -> Result<AppSettings, String> {
    if settings.download_dir.trim().is_empty() {
        settings.download_dir = state.paths.downloads_dir.to_string_lossy().into_owned();
    }
    let prev = state.db.get_settings().unwrap_or_default();
    state.db.save_settings(&settings).map_err(err_str)?;

    if prev.java_path != settings.java_path {
        let _ = state.start_or_restart_bridge(Some(&app)).await;
    }

    Ok(settings)
}
