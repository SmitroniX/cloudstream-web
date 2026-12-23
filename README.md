# CloudStream Web

**Self-hosted web server edition of [CloudStream Desktop](https://github.com/hehewhy321-afk/cloudstream-desktop)** (GPL-3.0-or-later) — run CloudStream `.cs3` extensions from any browser with a Rust (`axum`) web backend, embedded stream/subtitle/image proxy, SSE live events, and the self-contained JVM `.cs3` extension runtime.

## Architecture

| Component | Path | Role |
|---|---|---|
| **Web Server (`cs-web`)** | [`crates/cs-web/`](crates/cs-web/) | Single `axum` binary serving the React SPA (`dist/`), `/api/rpc/{cmd}`, `/api/events` (SSE), `/api/upload/cs3`, `/api/backup/*`, password authentication (`CS_WEB_PASSWORD`), and nested `/proxy/*` routes. |
| **Stream Proxy (`cs-proxy`)** | [`crates/cs-proxy/`](crates/cs-proxy/) | Embedded same-origin HLS `.m3u8` rewriter, Range/Turbo prefetcher, `.srt`/`.ass` → WebVTT subtitle converter, image proxy, Watch Together WebSocket hub, and SSRF guard blocking private/loopback/metadata IPs. |
| **Core & Bridge** | [`crates/cs-core/`](crates/cs-core/), [`crates/cs-bridge/`](crates/cs-bridge/) | SQLite persistence (`rusqlite`), repository & `.cs3` manager, and NDJSON JSON-RPC sidecar bridge. |
| **`.cs3` JVM Runtime** | [`cs3-runtime/`](cs3-runtime/) | Kotlin/JVM sidecar translating `.cs3` `classes.dex` via `dex2jar`. |
| **Frontend UI** | [`src/`](src/) | React 19 + TypeScript + Tailwind CSS v4 + `hls.js` theater player, supporting both Tauri desktop and Web mode automatically. |

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `CS_WEB_BIND` | `0.0.0.0:8090` | Listen address & port |
| `CS_WEB_PASSWORD` | *(unset)* | **Strongly recommended** when exposed beyond localhost. Protects `/api/*` and `/proxy/*` via `HttpOnly` cookie + login UI (or `Authorization: Bearer`). |
| `CS_WEB_SECURE_COOKIE` | `false` | Set `true` when serving over HTTPS |
| `CS_DATA_DIR` | OS data dir | Persistent directory for SQLite DB, plugins, DEX cache, downloads |
| `CS_STATIC_DIR` | `./dist` | Built Vite frontend directory |
| `CS_RUNTIME_JAR` | auto-detected | Path to `cs3-runtime-all.jar` |
| `CS_ALLOW_PRIVATE_PROXY` | `false` | Keep `false` to block SSRF to loopback/private/cloud-metadata IPs |

## Build & Run from Source

```bash
# 1. Build JVM extension runtime
cd cs3-runtime && ./gradlew fatJar && cd ..

# 2. Build frontend SPA
npm ci && npm run build

# 3. Build web server binary
cargo build --release -p cs-web

# 4. Run
CS_WEB_BIND=0.0.0.0:8090 \
CS_WEB_PASSWORD='change-me-strong-password' \
CS_DATA_DIR=./data \
CS_STATIC_DIR=./dist \
CS_RUNTIME_JAR=./cs3-runtime/build/libs/cs3-runtime-all.jar \
./target/release/cloudstream-web
```

## License

GPL-3.0-or-later — derived from [hehewhy321-afk/cloudstream-desktop](https://github.com/hehewhy321-afk/cloudstream-desktop).
