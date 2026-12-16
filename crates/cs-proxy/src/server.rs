use crate::m3u8::{decode_url_b64, encode_url_b64, rewrite_m3u8};
use crate::media_probe::{probe_stream_media, spawn_audio_remux_body, StreamMediaInfo};
use crate::subtitle::to_webvtt;
use crate::watch_together::{
    generate_room_code, handle_watch_together_ws, WatchTogetherHostInfo, WatchTogetherHub,
};
use anyhow::{Context, Result};
use axum::body::Body;
use axum::extract::{Path, Query, State, WebSocketUpgrade};
use axum::http::header::{
    ACCEPT_RANGES, ACCESS_CONTROL_ALLOW_HEADERS, ACCESS_CONTROL_ALLOW_METHODS,
    ACCESS_CONTROL_ALLOW_ORIGIN, ACCESS_CONTROL_EXPOSE_HEADERS, CACHE_CONTROL, CONTENT_LENGTH,
    CONTENT_RANGE, CONTENT_TYPE, RANGE, REFERER,
};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get};
use axum::Router;
use dashmap::DashMap;
use serde::Deserialize;
use std::collections::HashMap;
use std::net::{SocketAddr, UdpSocket};
use std::sync::{Arc, RwLock};
use tokio::sync::{oneshot, Mutex as AsyncMutex};
use url::Url;
use uuid::Uuid;

#[derive(Clone)]
struct StreamSession {
    url: String,
    referer: Option<String>,
    headers: HashMap<String, String>,
}

#[derive(Clone)]
struct SubtitleSession {
    url: String,
    headers: HashMap<String, String>,
}

#[derive(Clone)]
struct ProxyState {
    client: Arc<RwLock<reqwest::Client>>,
    base_url: String,
    streams: Arc<DashMap<String, StreamSession>>,
    subtitles: Arc<DashMap<String, SubtitleSession>>,
    watch_together: Arc<WatchTogetherHub>,
}

impl ProxyState {
    fn http_client(&self) -> reqwest::Client {
        self.client
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }
}

pub struct ProxyServer {
    state: ProxyState,
    shutdown_tx: Option<oneshot::Sender<()>>,
    cast_port: Arc<AsyncMutex<Option<u16>>>,
    cast_shutdown_tx: Arc<std::sync::Mutex<Option<oneshot::Sender<()>>>>,
}

#[derive(Deserialize)]
struct UrlQuery {
    u: Option<String>,
}

#[derive(Deserialize)]
struct RemuxQuery {
    audio: Option<usize>,
    start: Option<f64>,
}
#[derive(Deserialize)]
struct ImageQuery {
    u: Option<String>,
    r: Option<String>,
}

impl ProxyServer {
    /// Start the local HTTP streaming/HLS/subtitle/image proxy strictly on `127.0.0.1:0`.
    pub async fn start() -> Result<Self> {
        Self::start_with_config(None, None, false).await
    }

    /// Start the local HTTP proxy with optional custom User-Agent, HTTP proxy URL, and TLS relaxation.
    pub async fn start_with_config(
        custom_user_agent: Option<String>,
        http_proxy_url: Option<String>,
        allow_insecure_ssl: bool,
    ) -> Result<Self> {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .context("Failed to bind cs-proxy to 127.0.0.1:0")?;
        let addr: SocketAddr = listener.local_addr()?;
        let base_url = format!("http://127.0.0.1:{}", addr.port());

        let client = build_proxy_client(
            custom_user_agent.as_deref(),
            http_proxy_url.as_deref(),
            allow_insecure_ssl,
        )?;

        let state = ProxyState {
            client: Arc::new(RwLock::new(client)),
            base_url,
            streams: Arc::new(DashMap::new()),
            subtitles: Arc::new(DashMap::new()),
            watch_together: Arc::new(WatchTogetherHub::new()),
        };

        let app = build_proxy_router(state.clone());

        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();

        tokio::spawn(async move {
            let server = axum::serve(listener, app).with_graceful_shutdown(async {
                let _ = shutdown_rx.await;
            });
            if let Err(err) = server.await {
                tracing::error!("cs-proxy server error: {err}");
            }
        });

        Ok(Self {
            state,
            shutdown_tx: Some(shutdown_tx),
            cast_port: Arc::new(AsyncMutex::new(None)),
            cast_shutdown_tx: Arc::new(std::sync::Mutex::new(None)),
        })
    }

    /// Hot-update the upstream HTTP client configuration (User-Agent, HTTP proxy, insecure SSL).
    pub fn configure_network(
        &self,
        custom_user_agent: Option<String>,
        http_proxy_url: Option<String>,
        allow_insecure_ssl: bool,
    ) -> Result<()> {
        let new_client = build_proxy_client(
            custom_user_agent.as_deref(),
            http_proxy_url.as_deref(),
            allow_insecure_ssl,
        )?;
        let mut guard = self
            .state
            .client
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *guard = new_client;
        Ok(())
    }

    pub fn base_url(&self) -> String {
        self.state.base_url.clone()
    }

    pub fn register_stream(
        &self,
        url: String,
        referer: Option<String>,
        headers: HashMap<String, String>,
    ) -> String {
        self.register_stream_with_kind(url, referer, headers, None)
    }

    pub fn register_stream_with_kind(
        &self,
        url: String,
        referer: Option<String>,
        headers: HashMap<String, String>,
        link_type: Option<&str>,
    ) -> String {
        let session_id = Uuid::new_v4().to_string();
        let is_hls = link_type
            .map(|lt| lt.eq_ignore_ascii_case("m3u8") || lt.eq_ignore_ascii_case("hls"))
            .unwrap_or(false)
            || is_hls_url(&url);
        self.state.streams.insert(
            session_id.clone(),
            StreamSession {
                url,
                referer,
                headers,
            },
        );
        if is_hls {
            format!("{}/stream/{}/index.m3u8", self.state.base_url, session_id)
        } else {
            format!("{}/stream/{}/direct", self.state.base_url, session_id)
        }
    }

    /// Ensures the shared on-demand LAN (`0.0.0.0:0`) HTTP/WS server is running
    /// and returns its bound port.
    async fn ensure_lan_server(&self) -> Result<u16> {
        let mut port_guard = self.cast_port.lock().await;
        if let Some(existing) = *port_guard {
            return Ok(existing);
        }

        let listener = tokio::net::TcpListener::bind("0.0.0.0:0")
            .await
            .context("Failed to bind LAN proxy server")?;
        let port = listener.local_addr()?.port();
        let lan_host = detect_lan_ip().unwrap_or_else(|| "127.0.0.1".to_string());
        let lan_state = ProxyState {
            client: Arc::clone(&self.state.client),
            base_url: format!("http://{lan_host}:{port}"),
            streams: Arc::clone(&self.state.streams),
            subtitles: Arc::clone(&self.state.subtitles),
            watch_together: Arc::clone(&self.state.watch_together),
        };
        let app = build_proxy_router(lan_state);
        let (tx, rx) = oneshot::channel::<()>();
        if let Ok(mut guard) = self.cast_shutdown_tx.lock() {
            *guard = Some(tx);
        }
        tokio::spawn(async move {
            let server = axum::serve(listener, app).with_graceful_shutdown(async {
                let _ = rx.await;
            });
            if let Err(err) = server.await {
                tracing::error!("cs-proxy LAN server error: {err}");
            }
        });
        *port_guard = Some(port);
        Ok(port)
    }

    /// Registers a stream and ensures an on-demand LAN (`0.0.0.0:0`) cast proxy is running
    /// so devices on the same network (Smart TVs, VLC mobile, Chromecast apps) can play it.
    pub async fn register_cast_stream(
        &self,
        url: String,
        referer: Option<String>,
        headers: HashMap<String, String>,
        link_type: Option<&str>,
    ) -> Result<String> {
        let port = self.ensure_lan_server().await?;
        let lan_host = detect_lan_ip().unwrap_or_else(|| "127.0.0.1".to_string());
        let session_id = Uuid::new_v4().to_string();
        let is_hls = link_type
            .map(|lt| lt.eq_ignore_ascii_case("m3u8") || lt.eq_ignore_ascii_case("hls"))
            .unwrap_or(false)
            || is_hls_url(&url);

        self.state.streams.insert(
            session_id.clone(),
            StreamSession {
                url,
                referer,
                headers,
            },
        );

        let base = format!("http://{lan_host}:{port}");
        if is_hls {
            Ok(format!("{base}/stream/{session_id}/index.m3u8"))
        } else {
            Ok(format!("{base}/stream/{session_id}/direct"))
        }
    }

    /// Ensures the LAN proxy/WebSocket server is listening and returns connection URLs
    /// for hosting a LAN Watch Together room.
    pub async fn start_watch_together_host(
        &self,
        room_code: Option<String>,
    ) -> Result<WatchTogetherHostInfo> {
        let port = self.ensure_lan_server().await?;
        let lan_host = detect_lan_ip().unwrap_or_else(|| "127.0.0.1".to_string());
        let code = room_code
            .as_deref()
            .map(WatchTogetherHub::normalize_code)
            .unwrap_or_else(generate_room_code);
        Ok(WatchTogetherHostInfo {
            lan_ws_url: format!("ws://{lan_host}:{port}/ws/watch-together/{code}"),
            local_ws_url: format!("ws://127.0.0.1:{port}/ws/watch-together/{code}"),
            room_code: code,
            port,
        })
    }

    pub async fn probe_url_tracks(
        &self,
        url: &str,
        referer: Option<&str>,
        headers: &HashMap<String, String>,
    ) -> StreamMediaInfo {
        probe_stream_media(url, referer, headers).await
    }

    pub fn register_subtitle(&self, url: String, headers: HashMap<String, String>) -> String {
        let sub_id = Uuid::new_v4().to_string();
        self.state
            .subtitles
            .insert(sub_id.clone(), SubtitleSession { url, headers });
        format!("{}/subtitle/{}", self.state.base_url, sub_id)
    }

    pub fn image_proxy_url(&self, url: &str, referer: Option<&str>) -> String {
        let encoded_u = encode_url_b64(url);
        match referer {
            Some(r) if !r.trim().is_empty() => {
                format!(
                    "{}/image?u={}&r={}",
                    self.state.base_url,
                    encoded_u,
                    encode_url_b64(r)
                )
            }
            _ => format!("{}/image?u={}", self.state.base_url, encoded_u),
        }
    }
}

impl Drop for ProxyServer {
    fn drop(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        if let Ok(mut guard) = self.cast_shutdown_tx.lock() {
            if let Some(tx) = guard.take() {
                let _ = tx.send(());
            }
        }
    }
}

fn build_proxy_router(state: ProxyState) -> Router {
    Router::new()
        .route("/stream/{session_id}/index.m3u8", any(handle_playlist))
        .route("/stream/{session_id}/playlist", any(handle_playlist))
        .route("/stream/{session_id}/segment", any(handle_segment))
        .route("/stream/{session_id}/direct", any(handle_direct))
        .route("/stream/{session_id}/tracks", get(handle_tracks).options(handle_cors_preflight))
        .route("/stream/{session_id}/remux", get(handle_remux).options(handle_cors_preflight))
        .route("/subtitle/{sub_id}", get(handle_subtitle).options(handle_cors_preflight))
        .route("/image", get(handle_image).options(handle_cors_preflight))
        .route("/ws/watch-together/{room_code}", get(ws_watch_together_handler))
        .with_state(state)
}

async fn ws_watch_together_handler(
    ws: WebSocketUpgrade,
    Path(room_code): Path<String>,
    State(state): State<ProxyState>,
) -> Response {
    handle_watch_together_ws(ws, Arc::clone(&state.watch_together), room_code).await
}

fn detect_lan_ip() -> Option<String> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    let addr = socket.local_addr().ok()?;
    Some(addr.ip().to_string())
}

async fn handle_cors_preflight() -> Response {
    let mut resp = StatusCode::NO_CONTENT.into_response();
    apply_cors_headers(resp.headers_mut());
    resp
}

async fn handle_playlist(
    State(state): State<ProxyState>,
    Path(session_id): Path<String>,
    Query(query): Query<UrlQuery>,
    method: Method,
) -> Response {
    if method == Method::OPTIONS {
        return handle_cors_preflight().await;
    }

    let Some(session) = state.streams.get(&session_id).map(|s| s.clone()) else {
        return error_response(StatusCode::NOT_FOUND, "Unknown stream session");
    };

    let target_url = match query.u {
        Some(ref encoded) => match decode_target_url(encoded) {
            Some(u) => u,
            None => return error_response(StatusCode::BAD_REQUEST, "Invalid target URL"),
        },
        None => session.url.clone(),
    };

    let req_headers = build_upstream_headers(&session.headers, session.referer.as_deref(), None);
    let client = state.http_client();
    let upstream = match client.get(&target_url).headers(req_headers).send().await {
        Ok(r) => r,
        Err(e) => return error_response(StatusCode::BAD_GATEWAY, &format!("Upstream error: {e}")),
    };

    let status = StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let final_url = upstream.url().clone();
    if !status.is_success() {
        return error_response(status, &format!("Upstream returned HTTP {status}"));
    }

    let body_text = match upstream.text().await {
        Ok(t) => t,
        Err(e) => {
            return error_response(
                StatusCode::BAD_GATEWAY,
                &format!("Failed to read playlist: {e}"),
            )
        }
    };

    let base_parsed = final_url;
    let rewritten = rewrite_m3u8(&body_text, &base_parsed, &state.base_url, &session_id);

    let mut resp = Response::new(Body::from(rewritten));
    *resp.status_mut() = StatusCode::OK;
    resp.headers_mut().insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/vnd.apple.mpegurl; charset=utf-8"),
    );
    apply_cors_headers(resp.headers_mut());
    resp
}

async fn handle_segment(
    State(state): State<ProxyState>,
    Path(session_id): Path<String>,
    Query(query): Query<UrlQuery>,
    method: Method,
    incoming_headers: HeaderMap,
) -> Response {
    if method == Method::OPTIONS {
        return handle_cors_preflight().await;
    }

    let Some(session) = state.streams.get(&session_id).map(|s| s.clone()) else {
        return error_response(StatusCode::NOT_FOUND, "Unknown stream session");
    };

    let Some(target_url) = query.u.as_deref().and_then(decode_target_url) else {
        return error_response(StatusCode::BAD_REQUEST, "Missing or invalid 'u' query param");
    };

    let client = state.http_client();
    proxy_byte_stream(&client, &target_url, &session, &incoming_headers, method).await
}

async fn handle_direct(
    State(state): State<ProxyState>,
    Path(session_id): Path<String>,
    method: Method,
    incoming_headers: HeaderMap,
) -> Response {
    if method == Method::OPTIONS {
        return handle_cors_preflight().await;
    }

    let Some(session) = state.streams.get(&session_id).map(|s| s.clone()) else {
        return error_response(StatusCode::NOT_FOUND, "Unknown stream session");
    };

    let client = state.http_client();
    proxy_byte_stream(
        &client,
        &session.url,
        &session,
        &incoming_headers,
        method,
    )
    .await
}

async fn handle_tracks(
    State(state): State<ProxyState>,
    Path(session_id): Path<String>,
) -> Response {
    let Some(session) = state.streams.get(&session_id).map(|s| s.clone()) else {
        return error_response(StatusCode::NOT_FOUND, "Unknown stream session");
    };

    let info = probe_stream_media(&session.url, session.referer.as_deref(), &session.headers).await;
    let body = serde_json::to_string(&info).unwrap_or_else(|_| "{}".to_string());
    let mut resp = Response::new(Body::from(body));
    *resp.status_mut() = StatusCode::OK;
    resp.headers_mut().insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    apply_cors_headers(resp.headers_mut());
    resp
}

async fn handle_remux(
    State(state): State<ProxyState>,
    Path(session_id): Path<String>,
    Query(query): Query<RemuxQuery>,
) -> Response {
    let Some(session) = state.streams.get(&session_id).map(|s| s.clone()) else {
        return error_response(StatusCode::NOT_FOUND, "Unknown stream session");
    };

    let audio_idx = query.audio.unwrap_or(0);
    let start_secs = query.start.unwrap_or(0.0).max(0.0);
    let body = match spawn_audio_remux_body(
        &session.url,
        session.referer.as_deref(),
        &session.headers,
        audio_idx,
        start_secs,
    ) {
        Ok(b) => b,
        Err(e) => return error_response(StatusCode::BAD_GATEWAY, &format!("{e:#}")),
    };

    let mut resp = Response::new(body);
    *resp.status_mut() = StatusCode::OK;
    resp.headers_mut()
        .insert(CONTENT_TYPE, HeaderValue::from_static("video/mp4"));
    apply_cors_headers(resp.headers_mut());
    resp
}

async fn proxy_byte_stream(
    client: &reqwest::Client,
    target_url: &str,
    session: &StreamSession,
    incoming_headers: &HeaderMap,
    method: Method,
) -> Response {
    let range_header = incoming_headers.get(RANGE);
    let req_headers =
        build_upstream_headers(&session.headers, session.referer.as_deref(), range_header);

    let req_method = if method == Method::HEAD {
        reqwest::Method::HEAD
    } else {
        reqwest::Method::GET
    };

    let upstream = match client
        .request(req_method, target_url)
        .headers(req_headers)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return error_response(StatusCode::BAD_GATEWAY, &format!("Upstream error: {e}")),
    };

    let status = StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let upstream_headers = upstream.headers().clone();

    let mut resp = if method == Method::HEAD {
        Response::new(Body::empty())
    } else {
        Response::new(Body::from_stream(upstream.bytes_stream()))
    };
    *resp.status_mut() = status;

    for hdr in [CONTENT_TYPE, CONTENT_LENGTH, CONTENT_RANGE, ACCEPT_RANGES] {
        if let Some(val) = upstream_headers.get(&hdr) {
            resp.headers_mut().insert(hdr, val.clone());
        }
    }
    if !resp.headers().contains_key(ACCEPT_RANGES) {
        resp.headers_mut()
            .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    }

    apply_cors_headers(resp.headers_mut());
    resp
}

async fn handle_subtitle(
    State(state): State<ProxyState>,
    Path(sub_id): Path<String>,
) -> Response {
    let Some(sub) = state.subtitles.get(&sub_id).map(|s| s.clone()) else {
        return error_response(StatusCode::NOT_FOUND, "Unknown subtitle ID");
    };

    let req_headers = build_upstream_headers(&sub.headers, None, None);
    let client = state.http_client();
    let upstream = match client.get(&sub.url).headers(req_headers).send().await {
        Ok(r) => r,
        Err(e) => return error_response(StatusCode::BAD_GATEWAY, &format!("Upstream error: {e}")),
    };

    let status = StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    if !status.is_success() {
        return error_response(status, &format!("Upstream subtitle HTTP {status}"));
    }

    let bytes = match upstream.bytes().await {
        Ok(b) => b,
        Err(e) => {
            return error_response(
                StatusCode::BAD_GATEWAY,
                &format!("Failed to read subtitle bytes: {e}"),
            )
        }
    };

    let vtt = to_webvtt(&bytes);
    let mut resp = Response::new(Body::from(vtt));
    *resp.status_mut() = StatusCode::OK;
    resp.headers_mut().insert(
        CONTENT_TYPE,
        HeaderValue::from_static("text/vtt; charset=utf-8"),
    );
    apply_cors_headers(resp.headers_mut());
    resp
}

async fn handle_image(
    State(state): State<ProxyState>,
    Query(query): Query<ImageQuery>,
) -> Response {
    let Some(target_url) = query.u.as_deref().and_then(decode_target_url) else {
        return error_response(StatusCode::BAD_REQUEST, "Missing or invalid 'u' query param");
    };
    let referer = query.r.as_deref().and_then(decode_target_url);

    let req_headers = build_upstream_headers(&HashMap::new(), referer.as_deref(), None);
    let client = state.http_client();
    let upstream = match client
        .get(&target_url)
        .headers(req_headers)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return error_response(StatusCode::BAD_GATEWAY, &format!("Upstream error: {e}")),
    };

    let status = StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let content_type = upstream.headers().get(CONTENT_TYPE).cloned();
    let content_length = upstream.headers().get(CONTENT_LENGTH).cloned();

    let mut resp = Response::new(Body::from_stream(upstream.bytes_stream()));
    *resp.status_mut() = status;
    if let Some(ct) = content_type {
        resp.headers_mut().insert(CONTENT_TYPE, ct);
    }
    if let Some(cl) = content_length {
        resp.headers_mut().insert(CONTENT_LENGTH, cl);
    }
    resp.headers_mut().insert(
        CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=86400"),
    );
    apply_cors_headers(resp.headers_mut());
    resp
}

fn decode_target_url(raw: &str) -> Option<String> {
    if raw.starts_with("http://") || raw.starts_with("https://") {
        return Some(raw.to_string());
    }
    decode_url_b64(raw)
}

fn build_upstream_headers(
    headers: &HashMap<String, String>,
    referer: Option<&str>,
    range: Option<&HeaderValue>,
) -> HeaderMap {
    let mut map = HeaderMap::new();
    for (k, v) in headers {
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(v),
        ) {
            map.insert(name, val);
        }
    }
    if let Some(r) = referer {
        if !r.is_empty() && !map.contains_key(REFERER) {
            if let Ok(val) = HeaderValue::from_str(r) {
                map.insert(REFERER, val);
            }
        }
    }
    if let Some(rng) = range {
        map.insert(RANGE, rng.clone());
    }
    map
}

fn apply_cors_headers(headers: &mut HeaderMap) {
    headers.insert(ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    headers.insert(
        ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, HEAD, OPTIONS"),
    );
    headers.insert(
        ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("*"),
    );
    headers.insert(
        ACCESS_CONTROL_EXPOSE_HEADERS,
        HeaderValue::from_static("Content-Length, Content-Range, Accept-Ranges, Content-Type"),
    );
}

fn error_response(status: StatusCode, msg: &str) -> Response {
    let mut resp = (status, msg.to_string()).into_response();
    apply_cors_headers(resp.headers_mut());
    resp
}

fn is_hls_url(url: &str) -> bool {
    if let Ok(parsed) = Url::parse(url) {
        parsed.path().to_ascii_lowercase().ends_with(".m3u8")
    } else {
        url.to_ascii_lowercase().contains(".m3u8")
    }
}

fn build_proxy_client(
    custom_user_agent: Option<&str>,
    http_proxy_url: Option<&str>,
    allow_insecure_ssl: bool,
) -> Result<reqwest::Client> {
    let mut builder = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::limited(10))
        .tcp_nodelay(true)
        .pool_max_idle_per_host(16)
        .connect_timeout(std::time::Duration::from_secs(15));

    if let Some(ua) = custom_user_agent {
        let trimmed = ua.trim();
        if !trimmed.is_empty() {
            builder = builder.user_agent(trimmed);
        }
    }

    if let Some(proxy_url) = http_proxy_url {
        let trimmed = proxy_url.trim();
        if !trimmed.is_empty() {
            let proxy = reqwest::Proxy::all(trimmed)
                .with_context(|| format!("Invalid HTTP proxy URL: {trimmed}"))?;
            builder = builder.proxy(proxy);
        }
    }

    if allow_insecure_ssl {
        builder = builder.danger_accept_invalid_certs(true);
    }

    builder
        .build()
        .context("Failed to build reqwest client for cs-proxy")
}
