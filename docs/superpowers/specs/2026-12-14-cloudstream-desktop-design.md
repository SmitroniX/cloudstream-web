# CloudStream Desktop — Design Specification

## 1. Intent & Why
CloudStream (`recloudstream/cloudstream`) is a popular Android media-streaming application whose ecosystem depends on third-party `.cs3` extensions. There is no native Rust desktop client for Windows and Linux that runs existing `.cs3` extensions smoothly out of the box without a full Android emulator.

This project builds **CloudStream Desktop**: a fast, native-feeling Windows and Linux desktop application powered by **Rust (Tauri v2)** with full runtime support for existing **CloudStream `.cs3` extensions**, built-in HLS/MP4 playback, and optional external `mpv`/`vlc` launching.

## 2. Goals
- **Full `.cs3` Extension Compatibility:** Add CloudStream repository URLs (`repo.json` -> `plugins.json`), install/update/toggle/uninstall `.cs3` plugins, import local `.cs3` files, and execute real `MainAPI` & `ExtractorApi` providers.
- **Smooth Out-of-the-Box Playback:** Built-in theater video player (`hls.js` + HTML5 `<video>`) backed by a local Rust HTTP/HLS/subtitle/image proxy (`cs-proxy`) that injects required `Referer`/custom headers, rewrites HLS manifests, converts SRT/ASS to WebVTT, and supports Range seeking.
- **External Player Integration:** Auto-detect `mpv`, `vlc`, and `ffplay` on Windows and Linux, pass headers/subtitles/start-time, and track `mpv` IPC playback progress when used.
- **Persistent Desktop Experience:** Local SQLite database (`rusqlite` bundled) for repositories, installed plugins, library bookmarks, watch history/resume progress, download queue, and app settings.
- **Cross-Platform (Windows & Linux):** Clean native paths (`directories::ProjectDirs`), no system SQLite dependency, hidden console windows on Windows subprocesses, and CI workflow for both `windows-latest` and `ubuntu-latest`.

## 3. Non-Goals
- Running full Android UI (`Activity`/`Fragment`/Compose views inside custom plugin settings screens) — plugin `openSettings` UI callbacks are stubbed safely on desktop.
- Bundling pirated/third-party repositories by default — users add their own repository URLs or local `.cs3` files.
- Supporting macOS in the initial release (focus is Windows and Linux as requested).

## 4. Architecture & Approaches Considered
1. **Pure Rust + Custom WASM/JS Plugin Format:** Single binary, no JVM, but breaks compatibility with all existing `.cs3` CloudStream extensions. Rejected.
2. **Full Kotlin/Compose Multiplatform Desktop Port:** Keeps JVM native, but loses Rust backend, lightweight Tauri shell, and Rust streaming proxy/downloader. Rejected.
3. **Chosen Approach — Rust (Tauri v2 + `axum` proxy + `rusqlite`) + Isolated JVM `.cs3` Runtime Sidecar:**
   - **Frontend (`src/`):** React 19 + TypeScript + Tailwind CSS v4 + `hls.js` + `lucide-react`.
   - **Desktop Shell (`src-tauri/`):** Tauri v2 bridging UI commands, external player launcher (`mpv`/`vlc`), and lifecycle management.
   - **Core & Proxy (`crates/cs-core`, `crates/cs-proxy`):** SQLite persistence, repository/plugin manager, async downloader, and local HTTP streaming/HLS/subtitle/image proxy on `127.0.0.1:0`.
   - **JVM Bridge & Runtime (`crates/cs-bridge`, `cs3-runtime/`):** Self-contained Gradle-wrapped Kotlin/Java sidecar communicating over NDJSON JSON-RPC 2.0 (`stdin`/`stdout`, with `System.out` redirected to `System.err` at startup). Translates `.cs3` `classes.dex` -> JVM `.jar` via `dex-translator` (cached by SHA-256) and executes plugins against CloudStream 4.x APIs + `android.*` compatibility shims.

## 5. Constraints & Security
- **IPC Isolation:** `System.out` is captured for JSON-RPC before any plugin loads and redirected to `System.err` so plugin stdout logging never corrupts IPC framing.
- **Subprocess Lifecycle:** `cs-bridge` spawns Java with `CREATE_NO_WINDOW` on Windows, captures stderr into a diagnostic ring buffer, enforces per-call timeouts, and kills the child cleanly on exit.
- **Plugin Isolation:** Each `.cs3` runs in its own `URLClassLoader` with isolated per-plugin storage directories and error boundaries (`Throwable` caught per RPC call).
- **Local Proxy Binding:** `cs-proxy` binds strictly to `127.0.0.1:0` with ephemeral port assignment.
