# CloudStream Desktop

Cross-platform Windows & Linux desktop media streaming client built in Rust (**Tauri v2**) with native `.cs3` CloudStream extension support via an isolated JVM sidecar, a local Rust HTTP/HLS/subtitle/image proxy, a built-in `hls.js` theater player, and external `mpv` / `vlc` / `ffplay` integration.

## Architecture

- **`src/`** — React 19 + TypeScript + Tailwind CSS v4 + `hls.js` desktop UI.
- **`src-tauri/`** — Tauri v2 application shell, IPC command handlers, and external player launcher / `mpv` IPC progress tracker.
- **`crates/cs-core/`** — Canonical `camelCase` data models, platform paths, SQLite (`rusqlite` bundled) persistence, repository/plugin manager, and async download manager.
- **`crates/cs-proxy/`** — Local `127.0.0.1:0` `axum` proxy rewriting HLS manifests, injecting `Referer`/custom headers, supporting HTTP `Range` seeking, proxying images, and converting `.srt`/`.ass` subtitles to WebVTT.
- **`crates/cs-bridge/`** — Rust subprocess manager & multiplexed NDJSON JSON-RPC 2.0 client for the JVM sidecar.
- **`cs3-runtime/`** — Self-contained Gradle-wrapped Kotlin/JVM sidecar translating `.cs3` DEX plugins (`dex2jar`) and running CloudStream `MainAPI` / `ExtractorApi` providers with Android compatibility shims.

---

## Prerequisites

### Common
- **Rust** (`rustup` / `cargo` — `1.93.1` or newer)
- **Node.js 22+** and `npm`
- **Java 17–25** (e.g., Eclipse Temurin JDK 21 or 25) available via `JAVA_HOME`, `PATH`, or configured in **Settings -> Java Path**. No global Gradle installation is needed; `cs3-runtime/` includes a Gradle 9.2.1 wrapper.

### Windows
- **Windows 10 / 11** (WebView2 Runtime is included on modern Windows)
- **Visual Studio Build Tools** (MSVC C++ toolchain + Windows SDK for Rust/Tauri)

### Linux (Debian / Ubuntu)
Install the Tauri v2 / WebKitGTK system packages:

```bash
sudo apt-get update
sudo apt-get install -y \
  libwebkit2gtk-4.1-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev \
  libssl-dev \
  libxdo-dev \
  build-essential \
  curl \
  wget \
  file \
  patchelf
```

### Optional Media Tools
- **`mpv`**, **`vlc`**, or **`ffplay`** — Auto-detected for external playback. Launching **`mpv`** automatically attaches an IPC socket/pipe (`--input-ipc-server`) to sync watch progress back to the local database.
- **`ffmpeg`** — Used when downloading HLS (`.m3u8`) streams as `.mp4` (falls back to concatenated `.ts` segments if `ffmpeg` is absent).

---

## Building & Running

### 1. Build the JVM `.cs3` Runtime JAR
The desktop app expects `cs3-runtime/build/libs/cs3-runtime-all.jar` at runtime and when bundling.

**Windows (PowerShell):**
```powershell
cd cs3-runtime
.\gradlew.bat fatJar
cd ..
```

**Linux:**
```bash
cd cs3-runtime
chmod +x gradlew
./gradlew fatJar
cd ..
```

### 2. Install Frontend Dependencies
```bash
npm install
```

### 3. Run in Development Mode
Either launch via the Tauri v2 CLI (which starts Vite automatically and opens the native window):

```bash
npx @tauri-apps/cli@2 dev
```

Or run the frontend and Rust backend in two separate terminals:
```bash
# Terminal 1 (Vite dev server on http://localhost:1420)
npm run dev

# Terminal 2 (Tauri shell)
cargo run -p cloudstream-desktop
```

### 4. Build Standalone Single-File Release & Installers (Embedded JRE)
Use the release packaging scripts to build `cs3-runtime-all.jar`, stage a minimized `jlink` JRE + `cs3-runtime-all.jar` into `src-tauri/embedded-runtime.zip`, build the production frontend (`dist/`), and compile the Tauri release binary with `--features "custom-protocol,embed-runtime"` (DevTools stripped). Both the frontend and compressed JVM runtime are compiled directly inside the executable—no sibling `resources/` folder and no system Java installation required. On first launch, the embedded runtime self-extracts once into `<data_dir>/runtime/<hash>/`.

**Windows (PowerShell):**
```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-release.ps1
```
Produces:
- Single standalone executable: `dist-portable/CloudStreamDesktop.exe`
- Installers (when NSIS/WiX are available): `target/release/bundle/nsis/*.exe` and `target/release/bundle/msi/*.msi`

**Linux:**
```bash
chmod +x scripts/build-release.sh
./scripts/build-release.sh
```
Produces:
- Single standalone binary: `dist-portable/CloudStreamDesktop`
- Packages: `target/release/bundle/deb/*.deb` and `target/release/bundle/appimage/*.AppImage`

> **Java Discovery Priority:** At runtime, CloudStream Desktop checks (1) explicit **Settings → Java Path**, (2) self-extracted embedded JRE (`<data_dir>/runtime/<hash>/jre`), (3) executable-adjacent `resources/jre/` or `jre/`, (4) `JAVA_HOME`, and (5) `PATH` / standard system JDK directories.

---

## Running Tests

### JVM Sidecar Tests (`cs3-runtime`)
```powershell
# Windows
cd cs3-runtime
.\gradlew.bat test fatJar
```
```bash
# Linux
cd cs3-runtime
./gradlew test fatJar
```

### Rust Workspace Tests
```bash
cargo test --workspace
```

### Frontend Typecheck & Production Build
```bash
npx tsc --noEmit
npm run build
```

---

## External Player & Data Notes

- **External Players:** Detected across `PATH` and standard install locations (`Program Files`, `LocalAppData`, `scoop`, Chocolatey on Windows; `/usr/bin`, `/usr/local/bin`, `/snap/bin`, and Flatpak exports on Linux). You can also specify a custom binary path in **Settings**.
- **Extensions:** Add CloudStream repository URLs (`repo.json` or `plugins.json`) or import local `.cs3` files on the **Extensions** page. Open the **JVM `.cs3` Runtime Diagnostics** drawer there to inspect Java detection, loaded plugins, live stderr logs, or restart the sidecar.
- **Local Data & Cache:** Stored in platform-native `ProjectDirs("dev", "cloudstream", "CloudStreamDesktop")` directories (SQLite database `cloudstream.db`, downloaded `.cs3` plugins, SHA-256 DEX translation cache, and default downloads under `<Downloads>/CloudStream`).
