use axum::extract::{Request, State};
use axum::http::header::{AUTHORIZATION, COOKIE, SET_COOKIE};
use axum::http::{HeaderValue, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::Arc;
use uuid::Uuid;

pub const SESSION_COOKIE_NAME: &str = "cs_session";
pub const INTERNAL_QUERY_PARAM: &str = "__cs_internal";

#[derive(Clone)]
pub struct AuthConfig {
    password_hash: Option<[u8; 32]>,
    session_token: Option<String>,
    internal_key: String,
    secure_cookie: bool,
}

impl AuthConfig {
    pub fn from_env() -> Self {
        let password = std::env::var("CS_WEB_PASSWORD")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let secure_cookie = std::env::var("CS_WEB_SECURE_COOKIE")
            .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
            .unwrap_or(false);

        let session_salt = std::env::var("CS_WEB_SESSION_SECRET")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let (password_hash, session_token) = match password {
            Some(pw) => {
                let pw_hash = sha256_bytes(pw.as_bytes());
                let mut h = Sha256::new();
                h.update(b"cs-web-session-v1:");
                if let Some(salt) = session_salt {
                    h.update(salt.as_bytes());
                    h.update(b":");
                }
                h.update(&pw_hash);
                let token = hex::encode(h.finalize());
                (Some(pw_hash), Some(token))
            }
            None => (None, None),
        };

        let internal_key = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());

        Self {
            password_hash,
            session_token,
            internal_key,
            secure_cookie,
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.password_hash.is_some()
    }

    pub fn internal_query_suffix(&self) -> String {
        format!("?{INTERNAL_QUERY_PARAM}={}", self.internal_key)
    }

    pub fn verify_password(&self, candidate: &str) -> bool {
        let Some(expected) = self.password_hash else {
            return true;
        };
        let actual = sha256_bytes(candidate.as_bytes());
        ct_eq(&expected, &actual)
    }

    pub fn verify_token(&self, candidate: &str) -> bool {
        let Some(ref expected) = self.session_token else {
            return true;
        };
        if ct_eq(&sha256_bytes(expected.as_bytes()), &sha256_bytes(candidate.as_bytes())) {
            return true;
        }
        self.verify_password(candidate)
    }

    pub fn is_request_authenticated(&self, req: &Request) -> bool {
        if !self.is_enabled() {
            return true;
        }

        // Internal loopback key (used by ffprobe/ffmpeg for stream tracks/remux).
        if let Some(query) = req.uri().query() {
            for pair in query.split('&') {
                if let Some((k, v)) = pair.split_once('=') {
                    if k == INTERNAL_QUERY_PARAM
                        && ct_eq(
                            &sha256_bytes(self.internal_key.as_bytes()),
                            &sha256_bytes(v.as_bytes()),
                        )
                    {
                        return true;
                    }
                    if k == "token" && self.verify_token(v) {
                        return true;
                    }
                }
            }
        }

        if let Some(auth_hdr) = req.headers().get(AUTHORIZATION).and_then(|v| v.to_str().ok()) {
            if let Some(token) = auth_hdr.strip_prefix("Bearer ").or_else(|| auth_hdr.strip_prefix("bearer ")) {
                if self.verify_token(token.trim()) {
                    return true;
                }
            }
        }

        if let Some(cookie_hdr) = req.headers().get(COOKIE).and_then(|v| v.to_str().ok()) {
            for part in cookie_hdr.split(';') {
                let part = part.trim();
                if let Some((name, val)) = part.split_once('=') {
                    if name.trim() == SESSION_COOKIE_NAME && self.verify_token(val.trim()) {
                        return true;
                    }
                }
            }
        }

        false
    }

    pub fn session_cookie_header(&self) -> Option<HeaderValue> {
        let token = self.session_token.as_ref()?;
        let secure = if self.secure_cookie { "; Secure" } else { "" };
        let val = format!(
            "{SESSION_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000{secure}"
        );
        HeaderValue::from_str(&val).ok()
    }

    pub fn clear_cookie_header(&self) -> HeaderValue {
        let secure = if self.secure_cookie { "; Secure" } else { "" };
        HeaderValue::from_str(&format!(
            "{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure}"
        ))
        .unwrap_or_else(|_| HeaderValue::from_static("cs_session=; Path=/; HttpOnly; Max-Age=0"))
    }
}

fn sha256_bytes(input: &[u8]) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(input);
    h.finalize().into()
}

fn ct_eq(a: &[u8; 32], b: &[u8; 32]) -> bool {
    let mut diff = 0u8;
    for i in 0..32 {
        diff |= a[i] ^ b[i];
    }
    diff == 0
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatusResponse {
    pub auth_required: bool,
    pub authenticated: bool,
}

#[derive(Deserialize)]
pub struct LoginRequest {
    pub password: String,
}

pub async fn auth_status_handler(
    State(auth): State<Arc<AuthConfig>>,
    req: Request,
) -> Json<AuthStatusResponse> {
    Json(AuthStatusResponse {
        auth_required: auth.is_enabled(),
        authenticated: auth.is_request_authenticated(&req),
    })
}

pub async fn login_handler(
    State(auth): State<Arc<AuthConfig>>,
    Json(body): Json<LoginRequest>,
) -> Response {
    if !auth.verify_password(&body.password) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Invalid password" })),
        )
            .into_response();
    }

    let mut resp = (
        StatusCode::OK,
        Json(AuthStatusResponse {
            auth_required: auth.is_enabled(),
            authenticated: true,
        }),
    )
        .into_response();

    if let Some(cookie) = auth.session_cookie_header() {
        resp.headers_mut().insert(SET_COOKIE, cookie);
    }
    resp
}

pub async fn logout_handler(State(auth): State<Arc<AuthConfig>>) -> Response {
    let mut resp = (
        StatusCode::OK,
        Json(AuthStatusResponse {
            auth_required: auth.is_enabled(),
            authenticated: !auth.is_enabled(),
        }),
    )
        .into_response();
    resp.headers_mut().insert(SET_COOKIE, auth.clear_cookie_header());
    resp
}

pub async fn require_auth_middleware(
    State(auth): State<Arc<AuthConfig>>,
    req: Request,
    next: Next,
) -> Response {
    if auth.is_request_authenticated(&req) {
        next.run(req).await
    } else {
        (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Authentication required" })),
        )
            .into_response()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;

    #[test]
    fn password_and_cookie_auth_enforced() {
        let pw_hash = sha256_bytes(b"s3cr3t-pass");
        let mut h = Sha256::new();
        h.update(b"cs-web-session-v1:");
        h.update(&pw_hash);
        let token = hex::encode(h.finalize());

        let cfg = AuthConfig {
            password_hash: Some(pw_hash),
            session_token: Some(token.clone()),
            internal_key: "internal-test-key".to_string(),
            secure_cookie: false,
        };

        assert!(cfg.verify_password("s3cr3t-pass"));
        assert!(!cfg.verify_password("wrong"));

        let unauth = Request::builder().uri("/api/rpc/list_repos").body(Body::empty()).unwrap();
        assert!(!cfg.is_request_authenticated(&unauth));

        let with_cookie = Request::builder()
            .uri("/api/rpc/list_repos")
            .header(COOKIE, format!("{SESSION_COOKIE_NAME}={token}"))
            .body(Body::empty())
            .unwrap();
        assert!(cfg.is_request_authenticated(&with_cookie));

        let with_bearer = Request::builder()
            .uri("/api/rpc/list_repos")
            .header(AUTHORIZATION, "Bearer s3cr3t-pass")
            .body(Body::empty())
            .unwrap();
        assert!(cfg.is_request_authenticated(&with_bearer));

        let with_internal = Request::builder()
            .uri("/proxy/stream/1/direct?__cs_internal=internal-test-key")
            .body(Body::empty())
            .unwrap();
        assert!(cfg.is_request_authenticated(&with_internal));
    }
}
