# Contributing to CloudStream Desktop

Thank you for your interest in contributing to **CloudStream Desktop**! This guide covers the local development setup, repository layout, verification commands, and pull request workflow.

## Prerequisites

### Common Tools
- **Rust** (`rustup` / `cargo`, `1.93.1` or newer recommended)
- **Node.js 22+** and `npm`
- **Java 17–25** (for example, Eclipse Temurin JDK 21) accessible via `JAVA_HOME`, `PATH`, or **Settings → Java Path**
  - No global Gradle installation is required; `cs3-runtime/` includes a Gradle wrapper (`gradlew` / `gradlew.bat`).

### Windows
- **Windows 10 / 11** (WebView2 Runtime is preinstalled on modern Windows)
- **Visual Studio Build Tools** with the **Desktop development with C++** workload (MSVC toolchain + Windows SDK)

### Linux (Debian / Ubuntu)
Install the required Tauri v2 and WebKitGTK system dependencies:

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
  patchelf \
  zip
```

### Optional Media Tools
- **`mpv`**, **`vlc`**, or **`ffplay`** — External playback testing (`mpv` also supports IPC watch-progress syncing).
- **`ffmpeg`** — Muxing downloaded HLS (`.m3u8`) streams into `.mp4`.

---

## Repository Layout

- **`crates/`** — Rust workspace library crates:
  - `crates/cs-core/` — Canonical `camelCase` data models, platform paths, SQLite (`rusqlite`) persistence, repository/plugin manager, and download manager.
  - `crates/cs-proxy/` — Local `127.0.0.1:0` `axum` proxy for HLS manifest rewriting, custom header injection, HTTP `Range` seeking, image proxying, and `.srt`/`.ass` → WebVTT conversion.
  - `crates/cs-bridge/` — Subprocess lifecycle manager and multiplexed NDJSON JSON-RPC 2.0 client for the JVM sidecar.
- **`cs3-runtime/`** — Gradle-wrapped Kotlin/JVM sidecar that translates `.cs3` DEX plugins via `dex2jar` and executes CloudStream `MainAPI` / `ExtractorApi` providers with Android compatibility shims.
- **`src-tauri/`** — Tauri v2 desktop application shell, IPC commands, external player launcher, embedded runtime extraction, and bundle configuration (`tauri.conf.json`).
- **`src/`** — React 19 + TypeScript + Tailwind CSS v4 + `hls.js` desktop frontend.
- **`scripts/`** — Release packaging scripts (`build-release.ps1`, `build-release.sh`) for staging the minimized `jlink` JRE and building standalone/installer artifacts.

---

## Development Workflow

1. **Build the JVM `.cs3` Runtime JAR** (required by the desktop app at runtime):

   ```bash
   # Linux / macOS
   cd cs3-runtime
   chmod +x gradlew
   ./gradlew fatJar
   cd ..
   ```

   ```powershell
   # Windows (PowerShell)
   cd cs3-runtime
   .\gradlew.bat fatJar
   cd ..
   ```

2. **Install Frontend Dependencies**:

   ```bash
   npm install
   ```

3. **Launch the App in Development Mode**:

   ```bash
   npx @tauri-apps/cli@2 dev
   ```

   Alternatively, run the Vite dev server and the Tauri binary in separate terminals:

   ```bash
   # Terminal 1
   npm run dev

   # Terminal 2
   cargo run -p cloudstream-desktop
   ```

---

## Testing & Verification

Before opening a pull request, run the checks relevant to the components you touched (or the full suite below):

### JVM Sidecar (`cs3-runtime`)
```bash
# Linux
cd cs3-runtime && ./gradlew test fatJar
```
```powershell
# Windows (PowerShell)
cd cs3-runtime; .\gradlew.bat test fatJar
```

### Rust Workspace
```bash
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
```

### Frontend
```bash
npx tsc --noEmit
npm run build
```

---

## Pull Request Guidelines

- **Scope:** Keep pull requests focused on a single bug fix, feature, or refactor. Avoid unrelated formatting or file churn.
- **Checks:** Ensure all tests, `clippy` lints (`-D warnings`), TypeScript typechecks, and Vite builds pass cleanly without regressions.
- **Formatting:** Run `cargo fmt --check` for Rust edits and follow existing TypeScript/Kotlin conventions.
- **Description:** Summarize *what* changed, *why* it is needed, and *how* it was verified (including OS and test output). Link related issues when applicable.
- **License:** By contributing, you agree that your contributions will be licensed under the **GNU General Public License v3.0 or later** (`GPL-3.0-or-later`), as specified in [LICENSE](LICENSE).
