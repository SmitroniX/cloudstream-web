#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod player;
mod state;

use state::AppState;
use tauri::Manager;
use tracing::error;
use tracing_subscriber::EnvFilter;

fn main() {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info,cs_core=info,cs_proxy=info,cs_bridge=info"));

    tracing_subscriber::fmt().with_env_filter(filter).init();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let state = tauri::async_runtime::block_on(AppState::initialize(&handle))
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_runtime_status,
            commands::restart_runtime,
            commands::get_runtime_logs,
            commands::list_repos,
            commands::add_repo,
            commands::remove_repo,
            commands::fetch_repo_plugins,
            commands::list_installed_plugins,
            commands::install_plugin,
            commands::import_local_cs3,
            commands::toggle_plugin,
            commands::uninstall_plugin,
            commands::check_plugin_updates,
            commands::list_providers,
            commands::get_home_page,
            commands::search_provider,
            commands::search_all_providers,
            commands::get_media_details,
            commands::get_stream_links,
            commands::create_stream_session,
            commands::create_subtitle_url,
            commands::create_image_proxy_url,
            commands::detect_external_players,
            commands::launch_external_player,
            commands::list_library,
            commands::upsert_library_item,
            commands::remove_library_item,
            commands::list_watch_history,
            commands::save_watch_progress,
            commands::clear_watch_history,
            commands::list_downloads,
            commands::start_download,
            commands::cancel_download,
            commands::delete_download,
            commands::open_downloads_folder,
            commands::get_settings,
            commands::save_settings,
        ])
        .build(tauri::generate_context!())
        .unwrap_or_else(|err| {
            error!("Error while building CloudStream Desktop Tauri application: {err}");
            panic!("Failed to build Tauri application: {err}");
        });

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<AppState>() {
                tauri::async_runtime::block_on(state.shutdown());
            }
        }
    });
}
