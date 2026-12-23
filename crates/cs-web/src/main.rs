mod auth;
#[path = "../../../src-tauri/src/metadata.rs"]
mod metadata;
mod rpc;
mod state;

use std::convert::Infallible;
use std::net::SocketAddr;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Path as AxumPath, State};
use axum::http::header::{CACHE_CONTROL, CONTENT_DISPOSITION, CONTENT_TYPE};
use axum::http::{HeaderMap, HeaderValue, StatusCode, Uri};
use axum::middleware;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use cs_core::models::BackupBundle;
use cs_core::repo::RepoManager;
use futures_util::stream::{self, Stream};
use serde_json::json;
use tokio::sync::broadcast;
use tracing::{info, warn};

use crate::auth::{auth_status_handler, login_handler, logout_handler, require_auth_middleware, AuthConfig};
use crate::rpc::rpc_handler;
use crate::state::WebAppState;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "cs_web=info,cs_proxy=info,cs_bridge=info,cs_core=info".into()),
        )
        .init();

    let bind_raw = std::env::var("CS_WEB_BIND").unwrap_or_else(|_| "0.0.0.0:8090".to_string());
    let bind_addr: SocketAddr = bind_raw
        .parse()
        .map_err(|e| anyhow::anyhow!("Invalid CS_WEB_BIND '{bind_raw}': {e}"))?;

    let static_dir = resolve_static_dir();
    let block_private_ips = !matches!(
        std::env::var("CS_ALLOW_PRIVATE_PROXY")
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase()
            .as_str(),
        "1" | "true" | "yes"
    );

    let auth = Arc::new(AuthConfig::from_env());
    if auth.is_enabled() {
        info!("Authentication ENABLED via CS_WEB_PASSWORD");
    } else {
        warn!("Authentication DISABLED (CS_WEB_PASSWORD not set) — restrict access to localhost/LAN!");
    }

    let listener = tokio::net::TcpListener::bind(bind_addr).await?;
    let actual_addr = listener.local_addr()?;

    let (app_state, proxy_router) =
        WebAppState::initialize(actual_addr.port(), Arc::clone(&auth), block_private_ips)?;
    let app_state = Arc::new(app_state);

    // Kick off JVM sidecar + default repo seed + plugin loading in background.
    let boot_state = Arc::clone(&app_state);
    tokio::spawn(async move {
        boot_state.run_startup_tasks().await;
    });

    let protected_routes = Router::new()
        .route("/api/rpc/{cmd}", post(rpc_handler))
        .route("/api/events", get(events_sse_handler))
        .route(
            "/api/upload/cs3",
            post(upload_cs3_handler).layer(DefaultBodyLimit::max(64 * 1024 * 1024)),
        )
        .route("/api/backup/export", get(export_backup_handler))
        .route("/api/backup/import", post(import_backup_handler))
        .route("/api/downloads/{id}/file", get(download_file_handler))
        .with_state(Arc::clone(&app_state))
        .nest("/proxy", proxy_router)
        .layer(middleware::from_fn_with_state(
            Arc::clone(&auth),
            require_auth_middleware,
        ));

    let auth_routes = Router::new()
        .route("/api/auth/status", get(auth_status_handler))
        .route("/api/auth/login", post(login_handler))
        .route("/api/auth/logout", post(logout_handler))
        .with_state(Arc::clone(&auth));

    let health_route = Router::new().route("/api/health", get(|| async { Json(json!({ "ok": true })) }));

    let static_root = Arc::new(static_dir.clone());
    let app = Router::new()
        .merge(health_route)
        .merge(auth_routes)
        .merge(protected_routes)
        .fallback(move |uri: Uri| {
            let root = Arc::clone(&static_root);
            async move { serve_spa_asset(root, uri).await }
        });

    info!(
        "CloudStream Web listening on http://{actual_addr} (static: {}, data: {}, ssrf_guard: {block_private_ips})",
        static_dir.display(),
        app_state.paths.data_dir.display()
    );

    let shutdown_state = Arc::clone(&app_state);
    axum::serve(listener, app)
        .with_graceful_shutdown(async move {
            shutdown_signal().await;
            info!("Shutting down CloudStream Web...");
            shutdown_state.shutdown().await;
        })
        .await?;

    Ok(())
}

async fn events_sse_handler(
    State(state): State<Arc<WebAppState>>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let rx = state.events_tx.subscribe();
    let initial_boot = state.get_boot_state();
    let initial_ev = serde_json::to_string(&json!({
        "event": "runtime-status",
        "payload": initial_boot
    }))
    .unwrap_or_default();

    let stream = stream::unfold((Some(initial_ev), rx), |(first, mut rx)| async move {
        if let Some(init_data) = first {
            return Some((Ok(Event::default().data(init_data)), (None, rx)));
        }
        loop {
            match rx.recv().await {
                Ok(ev) => {
                    if let Ok(data) = serde_json::to_string(&ev) {
                        return Some((Ok(Event::default().data(data)), (None, rx)));
                    }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => return None,
            }
        }
    });

    Sse::new(stream).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(20))
            .text("ping"),
    )
}

async fn upload_cs3_handler(
    State(state): State<Arc<WebAppState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    if body.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Empty upload body" })),
        )
            .into_response();
    }

    let raw_name = headers
        .get("x-filename")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("uploaded-plugin.cs3");
    let safe_name: String = Path::new(raw_name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("uploaded-plugin.cs3")
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();

    let ext_ok = safe_name.to_ascii_lowercase().ends_with(".cs3")
        || safe_name.to_ascii_lowercase().ends_with(".jar");
    let final_name = if ext_ok {
        safe_name
    } else {
        format!("{safe_name}.cs3")
    };

    let tmp_path = std::env::temp_dir().join(format!("cs-upload-{}-{final_name}", uuid::Uuid::new_v4()));
    if let Err(err) = tokio::fs::write(&tmp_path, &body).await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": format!("Failed writing temp file: {err}") })),
        )
            .into_response();
    }

    let imported = RepoManager::import_local_cs3(&tmp_path, &state.paths.plugins_dir);
    let _ = tokio::fs::remove_file(&tmp_path).await;

    let installed = match imported {
        Ok(p) => p,
        Err(err) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": format!("{err:#}") })),
            )
                .into_response();
        }
    };

    if let Err(err) = state.db.upsert_installed_plugin(&installed) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": format!("{err:#}") })),
        )
            .into_response();
    }

    if installed.enabled {
        if state.bridge.read().await.is_none() {
            let _ = state.start_or_restart_bridge().await;
        }
        if let Some(bridge) = state.bridge.read().await.as_ref() {
            if let Err(err) = bridge
                .load_plugin(&installed.internal_name, Path::new(&installed.file_path))
                .await
            {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": format!("{err:#}") })),
                )
                    .into_response();
            }
        }
    }

    let _ = state.emit_plugins_loaded().await;
    (StatusCode::OK, Json(installed)).into_response()
}

async fn export_backup_handler(State(state): State<Arc<WebAppState>>) -> Response {
    match state.db.export_backup() {
        Ok(bundle) => {
            let mut resp = (StatusCode::OK, Json(bundle)).into_response();
            resp.headers_mut().insert(
                CONTENT_DISPOSITION,
                HeaderValue::from_static("attachment; filename=\"cloudstream-backup.json\""),
            );
            resp
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": format!("{err:#}") })),
        )
            .into_response(),
    }
}

async fn import_backup_handler(
    State(state): State<Arc<WebAppState>>,
    Json(bundle): Json<BackupBundle>,
) -> Response {
    let prev = state.db.get_settings().unwrap_or_default();
    if let Err(err) = state.db.import_backup(&bundle) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": format!("{err:#}") })),
        )
            .into_response();
    }
    if let Err(err) = state.apply_updated_settings(&prev, &bundle.settings).await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": format!("{err:#}") })),
        )
            .into_response();
    }
    (StatusCode::OK, Json(bundle)).into_response()
}

async fn download_file_handler(
    State(state): State<Arc<WebAppState>>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    let tasks = match state.db.list_downloads() {
        Ok(t) => t,
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": format!("{err:#}") })),
            )
                .into_response();
        }
    };
    let Some(task) = tasks.into_iter().find(|t| t.id == id) else {
        return (StatusCode::NOT_FOUND, "Download not found").into_response();
    };
    let path = PathBuf::from(&task.output_path);
    let Ok(bytes) = tokio::fs::read(&path).await else {
        return (StatusCode::NOT_FOUND, "Download file not available on disk").into_response();
    };
    let fname = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("video.mp4")
        .replace('"', "");
    let mut resp = (StatusCode::OK, bytes).into_response();
    resp.headers_mut().insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    if let Ok(val) = HeaderValue::from_str(&format!("attachment; filename=\"{fname}\"")) {
        resp.headers_mut().insert(CONTENT_DISPOSITION, val);
    }
    resp
}

async fn serve_spa_asset(root: Arc<PathBuf>, uri: Uri) -> Response {
    let req_path = uri.path().trim_start_matches('/');
    if req_path.starts_with("api/") || req_path.starts_with("proxy/") {
        return (StatusCode::NOT_FOUND, "Not found").into_response();
    }

    let mut rel = PathBuf::new();
    for comp in Path::new(req_path).components() {
        match comp {
            Component::Normal(seg) => rel.push(seg),
            Component::CurDir => {}
            _ => return (StatusCode::BAD_REQUEST, "Invalid path").into_response(),
        }
    }

    let candidate = if rel.as_os_str().is_empty() {
        root.join("index.html")
    } else {
        let joined = root.join(&rel);
        if joined.is_file() {
            joined
        } else {
            root.join("index.html")
        }
    };

    match tokio::fs::read(&candidate).await {
        Ok(bytes) => {
            let mime = guess_mime(&candidate);
            let mut resp = (StatusCode::OK, bytes).into_response();
            resp.headers_mut()
                .insert(CONTENT_TYPE, HeaderValue::from_static(mime));
            let cache_val = if req_path.starts_with("assets/") {
                "public, max-age=31536000, immutable"
            } else {
                "no-cache"
            };
            resp.headers_mut()
                .insert(CACHE_CONTROL, HeaderValue::from_static(cache_val));
            resp
        }
        Err(_) => (
            StatusCode::NOT_FOUND,
            "Frontend dist/ not found. Run `npm run build` or set CS_STATIC_DIR.",
        )
            .into_response(),
    }
}

fn guess_mime(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("html") => "text/html; charset=utf-8",
        Some("js" | "mjs") => "application/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        Some("wasm") => "application/wasm",
        _ => "application/octet-stream",
    }
}

fn resolve_static_dir() -> PathBuf {
    if let Ok(env_dir) = std::env::var("CS_STATIC_DIR") {
        let p = PathBuf::from(env_dir.trim());
        if p.is_dir() {
            return p;
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        let d = cwd.join("dist");
        if d.is_dir() {
            return d;
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let d = dir.join("dist");
            if d.is_dir() {
                return d;
            }
        }
    }
    PathBuf::from("dist")
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
