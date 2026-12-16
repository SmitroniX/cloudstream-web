<div align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="CloudStream Desktop Logo" width="96" height="96" />
  <h1>CloudStream Desktop</h1>
  <p><strong>Native Windows &amp; Linux desktop client for CloudStream <code>.cs3</code> extensions — powered by Rust, Tauri v2, and an embedded self-contained JVM extension runtime.</strong></p>

  <p>
    <a href="https://github.com/hehewhy321-afk/cloudstream-desktop/actions/workflows/build.yml">
      <img src="https://github.com/hehewhy321-afk/cloudstream-desktop/actions/workflows/build.yml/badge.svg" alt="Build & Test" />
    </a>
    <a href="https://github.com/hehewhy321-afk/cloudstream-desktop/releases">
      <img src="https://img.shields.io/github/v/release/hehewhy321-afk/cloudstream-desktop?include_prereleases&label=Release&color=f5b82e" alt="Latest Release" />
    </a>
    <a href="https://github.com/hehewhy321-afk/cloudstream-desktop/releases">
      <img src="https://img.shields.io/github/downloads/hehewhy321-afk/cloudstream-desktop/total?label=Downloads&color=22c55e" alt="Total Downloads" />
    </a>
    <a href="LICENSE">
      <img src="https://img.shields.io/badge/License-GPL--3.0-blue.svg" alt="GPL-3.0 License" />
    </a>
    <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20Linux-181C22?logo=windows&logoColor=white" alt="Platforms" />
    <img src="https://img.shields.io/badge/Built%20With-Rust%20%2B%20Tauri%20v2-orange" alt="Rust + Tauri v2" />
  </p>
</div>

<br />

<div align="center">
  <img src="docs/screenshots/app-home.png" alt="CloudStream Desktop Home Screen" width="920" />
</div>

---

## Highlights

- **Full Existing `.cs3` Extension Support** — Run real CloudStream Android extensions (`repo.json`, `plugins.json`, `.cs3` DEX plugins, and `cloudstreamrepo://` links) natively on Windows and Linux without an Android emulator.
- **Zero Prerequisites for End Users** — Release builds embed the frontend, Rust streaming proxy, `.cs3` runtime (`cs3-runtime-all.jar`), and a minimized `jlink` Java runtime inside a **single standalone executable** or **Windows/Linux installer**. No manual Java or external media player setup required.
- **Built-In Theater Player (`hls.js` + HTML5)** — Plays HLS (`.m3u8`) and direct video streams out of the box through an embedded local Rust HTTP/CORS/Range proxy, with automatic server fallback, persistent volume, 10-second cursor-idle HUD, custom subtitle styling, and keyboard shortcuts (`Space`, `Left/Right`, `Up/Down`, `M`, `F`, `Esc`).
- **Watch Together (P2P & LAN Sync)** — Host or join synchronized watch parties using either Internet P2P room codes (`CS-XXXXXX`) or a local Wi-Fi Rust WebSocket hub with live chat, quick emoji reactions, and latency readout right inside the theater player.
- **Interactive Setup Guide & ISP Bypass** — Built-in first-launch walkthrough and **Guide & Help** page featuring 1-click Cloudflare (`1.1.1.1`) / AdGuard DNS-over-HTTPS ISP bypass, per-extension custom mirror domains, and proxy settings.
- **External Player & LAN Casting (`Cast To` / `mpv` / `VLC`)** — Generate LAN stream URLs for Smart TVs and mobile players on the same Wi-Fi, or launch local `mpv`/`VLC` with live watch-progress sync.
- **Serivia-Inspired Cinema UI + System / Light / Dark Themes** — Stacked spotlight hero carousel with manual & auto-slide controls, **Recommended For You** personalization, collapsible sidebar, real-time `.cs3` plugin loading, dynamic per-plugin settings, expanded filters (**Asian Dramas**, **Cartoons**, **Others**), and Favorites management.

> See [CHANGELOG.md](CHANGELOG.md) for detailed release notes per version.

---

## Download & Install

Grab the latest build from [**GitHub Releases**](https://github.com/hehewhy321-afk/cloudstream-desktop/releases):

| Platform | Package | How to Use |
|---|---|---|
| **Windows (x64)** | `CloudStream Desktop_<version>_x64-setup.exe` *(Recommended)* | Standard Windows installer with Start Menu shortcut & uninstaller (`currentUser` install, no admin required). |
| **Windows (x64)** | `CloudStream Desktop_<version>_x64_en-US.msi` | Windows MSI enterprise/standard installer. |
| **Windows (x64)** | `CloudStreamDesktop-windows-x86_64.exe` *(Portable)* | Single-file executable — copy anywhere and double-click. Extracts its runtime automatically on first launch. |
| **Linux (x64)** | `.AppImage` / `.deb` | Run the AppImage (`chmod +x` then launch) or install the `.deb` via `sudo apt install ./CloudStream*.deb`. |
| **Linux (x64)** | `CloudStreamDesktop-linux-x86_64` *(Portable)* | Single-file executable (`chmod +x` then run). |

> **First Launch:** The first startup takes a couple of seconds while the self-contained runtime unpacks into your local app data folder. Every subsequent launch starts immediately.

---

## Architecture

| Component | Path | Responsibility |
|---|---|---|
| **Desktop UI** | [`src/`](src/) | React 19, TypeScript, Tailwind CSS v4, `hls.js` theater player, Serivia theme, and App Settings. |
| **Tauri Shell** | [`src-tauri/`](src-tauri/) | Native window host, 47 IPC commands, embedded runtime self-extractor, `cloudstreamrepo://` protocol handler, and external player launcher. |
| **Core Engine** | [`crates/cs-core/`](crates/cs-core/) | Canonical models, cross-platform paths, bundled SQLite (`rusqlite`), repository/`cloudstreamrepo://` parser, `.cs3` validator, and async downloader. |
| **Stream Proxy** | [`crates/cs-proxy/`](crates/cs-proxy/) | Local `127.0.0.1:0` `axum` server rewriting HLS playlists, forwarding headers/`Referer`/`Range`, proxying images, and converting `.srt`/`.ass` subtitles to WebVTT. |
| **Sidecar Bridge** | [`crates/cs-bridge/`](crates/cs-bridge/) | Subprocess lifecycle manager & multiplexed NDJSON JSON-RPC 2.0 client with `CREATE_NO_WINDOW` on Windows and crash auto-restart. |
| **`.cs3` JVM Runtime** | [`cs3-runtime/`](cs3-runtime/) | Self-contained Gradle 9.2.1 Kotlin/JVM sidecar translating `.cs3` `classes.dex` via `dex2jar`, shimming `com.lagradost.cloudstream3.*` & `android.*`, and running plugins in isolated `URLClassLoader`s. |

---

## Adding Extensions

1. Open **Extensions** in the sidebar.
2. Browse the pre-configured **Raghav Repo** or **Suggested Repositories** (including direct `cloudstreamrepo://` previews and the [CloudStream Extensions Wiki](https://cloudstream.miraheze.org/wiki/List_of_extensions)).
3. Click **Install** on any extension, or import a local `.cs3` file from disk.
4. Return to **Home** — your selected provider is remembered across app restarts and **Latest** feeds load automatically.

---

## Building from Source

### Prerequisites
- **Rust** (`1.93+` via `rustup`)
- **Node.js** (`22+`) & `npm`
- **JDK** (`17–25`, e.g., Eclipse Temurin JDK 21 or 25) with `jlink` — no global Gradle needed (`cs3-runtime/` includes Gradle 9.2.1 wrapper)
- **Linux only (Debian/Ubuntu):**
  ```bash
  sudo apt-get update && sudo apt-get install -y \
    libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev \
    libssl-dev libxdo-dev build-essential curl wget file patchelf zip
  ```

### Development Mode
```powershell
# 1. Build the JVM extension runtime JAR
cd cs3-runtime
.\gradlew.bat fatJar   # Linux: ./gradlew fatJar
cd ..

# 2. Install frontend packages & launch Tauri dev window
npm install
npx @tauri-apps/cli@2 dev
```

### Build True Single-File Release & Installers
**Windows (PowerShell):**
```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-release.ps1
```
Produces:
- `dist-portable/CloudStreamDesktop.exe` (single-file standalone executable)
- `target/release/bundle/nsis/CloudStream Desktop_<version>_x64-setup.exe`
- `target/release/bundle/msi/CloudStream Desktop_<version>_x64_en-US.msi`

**Linux:**
```bash
chmod +x scripts/build-release.sh
./scripts/build-release.sh
```

### Run Test Suites
```powershell
cd cs3-runtime && .\gradlew.bat test fatJar && cd ..
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
npx tsc --noEmit && npm run build
```

---

## Contributing & License

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines and [LICENSE](LICENSE) (GNU GPL v3.0).

## Disclaimer

CloudStream Desktop is a standalone media player and extension host shell. It does **not** bundle, host, or distribute any copyrighted media content. Users are solely responsible for the third-party repositories and `.cs3` extensions they choose to install and use.
