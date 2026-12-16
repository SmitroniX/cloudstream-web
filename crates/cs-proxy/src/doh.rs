use dashmap::DashMap;
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use serde::Deserialize;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DohProvider {
    System,
    Cloudflare,
    Google,
    Adguard,
    Quad9,
}

impl DohProvider {
    pub fn from_str_lossy(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "cloudflare" | "1.1.1.1" => Self::Cloudflare,
            "google" | "8.8.8.8" => Self::Google,
            "adguard" => Self::Adguard,
            "quad9" | "9.9.9.9" => Self::Quad9,
            _ => Self::System,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::System => "system",
            Self::Cloudflare => "cloudflare",
            Self::Google => "google",
            Self::Adguard => "adguard",
            Self::Quad9 => "quad9",
        }
    }

    fn endpoints(&self) -> Option<(&'static str, &'static str)> {
        match self {
            Self::System => None,
            Self::Cloudflare => Some((
                "https://1.1.1.1/dns-query",
                "https://1.0.0.1/dns-query",
            )),
            Self::Google => Some((
                "https://8.8.8.8/resolve",
                "https://8.8.4.4/resolve",
            )),
            Self::Adguard => Some((
                "https://94.140.14.14/dns-query",
                "https://1.1.1.1/dns-query",
            )),
            Self::Quad9 => Some((
                "https://9.9.9.9:5053/dns-query",
                "https://1.1.1.1/dns-query",
            )),
        }
    }
}

#[derive(Clone)]
struct CachedDnsEntry {
    addrs: Vec<IpAddr>,
    expires_at: Instant,
}

#[derive(Debug, Deserialize)]
struct DohJsonResponse {
    #[serde(rename = "Answer", default)]
    answer: Vec<DohAnswer>,
}

#[derive(Debug, Deserialize)]
struct DohAnswer {
    #[serde(rename = "type", default)]
    rr_type: u16,
    #[serde(rename = "TTL", default)]
    ttl: Option<u64>,
    #[serde(default)]
    data: String,
}

/// Parses a DNS-over-HTTPS JSON response into `(Vec<IpAddr>, min_ttl_secs)`.
/// Filters strictly for A (1) and AAAA (28) records and clamps TTL to `60..=600` seconds.
pub fn parse_doh_json_answers(json_body: &str) -> (Vec<IpAddr>, u64) {
    let Ok(parsed) = serde_json::from_str::<DohJsonResponse>(json_body) else {
        return (Vec::new(), 60);
    };

    let mut ips = Vec::new();
    let mut min_ttl: Option<u64> = None;

    for ans in parsed.answer {
        if ans.rr_type != 1 && ans.rr_type != 28 {
            continue;
        }
        if let Ok(ip) = ans.data.trim().parse::<IpAddr>() {
            if !ips.contains(&ip) {
                ips.push(ip);
            }
            if let Some(ttl) = ans.ttl {
                min_ttl = Some(min_ttl.map_or(ttl, |cur| cur.min(ttl)));
            }
        }
    }

    let clamped_ttl = min_ttl.unwrap_or(180).clamp(60, 600);
    (ips, clamped_ttl)
}

/// Asynchronous DNS-over-HTTPS resolver using direct-IP JSON endpoints so ISP DNS blocking
/// cannot intercept extension APIs or CDN/stream hosters, with transparent fallback to system DNS.
pub struct DohResolver {
    provider: DohProvider,
    doh_client: reqwest::Client,
    cache: Arc<DashMap<String, CachedDnsEntry>>,
}

impl DohResolver {
    pub fn new(provider: DohProvider) -> Self {
        let doh_client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(3))
            .timeout(Duration::from_secs(4))
            .tcp_nodelay(true)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            provider,
            doh_client,
            cache: Arc::new(DashMap::new()),
        }
    }

    async fn resolve_host(&self, host: String) -> Result<Addrs, Box<dyn std::error::Error + Send + Sync>> {
        let trimmed = host.trim().to_ascii_lowercase();

        // Bypass DoH for loopback, empty hosts, or bare IP addresses.
        if trimmed.is_empty() || trimmed == "localhost" {
            return system_lookup(&trimmed).await;
        }
        if let Ok(ip) = trimmed.parse::<IpAddr>() {
            let iter: Addrs = Box::new(std::iter::once(SocketAddr::new(ip, 0)));
            return Ok(iter);
        }

        let Some((primary, fallback)) = self.provider.endpoints() else {
            return system_lookup(&trimmed).await;
        };

        // Fast-path cache check
        if let Some(entry) = self.cache.get(&trimmed) {
            if Instant::now() < entry.expires_at && !entry.addrs.is_empty() {
                let sockets: Vec<SocketAddr> = entry
                    .addrs
                    .iter()
                    .copied()
                    .map(|ip| SocketAddr::new(ip, 0))
                    .collect();
                return Ok(Box::new(sockets.into_iter()));
            }
        }

        // Try primary, then secondary DoH endpoint
        for endpoint in [primary, fallback] {
            if let Some((ips, ttl_secs)) = query_doh_endpoint(&self.doh_client, endpoint, &trimmed).await {
                if !ips.is_empty() {
                    self.cache.insert(
                        trimmed,
                        CachedDnsEntry {
                            addrs: ips.clone(),
                            expires_at: Instant::now() + Duration::from_secs(ttl_secs),
                        },
                    );
                    let sockets: Vec<SocketAddr> =
                        ips.into_iter().map(|ip| SocketAddr::new(ip, 0)).collect();
                    return Ok(Box::new(sockets.into_iter()));
                }
            }
        }

        // Fallback to OS DNS if DoH endpoints are unreachable (e.g. offline/corporate proxy)
        system_lookup(&trimmed).await
    }
}

async fn query_doh_endpoint(
    client: &reqwest::Client,
    endpoint: &str,
    host: &str,
) -> Option<(Vec<IpAddr>, u64)> {
    // Query IPv4 (A) first for lowest connect latency on desktop streaming hosts,
    // and fall back to AAAA if no A records exist.
    for qtype in ["A", "AAAA"] {
        let resp = client
            .get(endpoint)
            .query(&[("name", host), ("type", qtype)])
            .header("Accept", "application/dns-json")
            .send()
            .await
            .ok()?;

        if !resp.status().is_success() {
            continue;
        }
        let body = resp.text().await.ok()?;
        let (ips, ttl) = parse_doh_json_answers(&body);
        if !ips.is_empty() {
            return Some((ips, ttl));
        }
    }
    None
}

async fn system_lookup(host: &str) -> Result<Addrs, Box<dyn std::error::Error + Send + Sync>> {
    let resolved: Vec<SocketAddr> = tokio::net::lookup_host((host, 0)).await?.collect();
    Ok(Box::new(resolved.into_iter()))
}

impl Resolve for DohResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_string();
        let provider = self.provider;
        let doh_client = self.doh_client.clone();
        let cache = Arc::clone(&self.cache);

        Box::pin(async move {
            let resolver = DohResolver {
                provider,
                doh_client,
                cache,
            };
            resolver.resolve_host(host).await
        })
    }
}
