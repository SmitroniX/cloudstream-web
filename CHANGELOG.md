# Changelog

All notable changes to **CloudStream Desktop** are documented in this file.

## [0.2.2] - 2026-12-16

### Playback, 4K Audio & Server Fixes
- **Fixed Missing 4K Audio & Surround Codec Playback:** Added background `ffprobe`/`ffmpeg` inspection (`/stream/{id}/tracks`) and zero-video-re-encode audio remuxing (`/stream/{id}/remux` copying 4K HEVC/H.264 while converting AC-3/E-AC-3/DTS/TrueHD tracks to AAC stereo), plus a silent-audio watchdog banner with quick Server / External Player fallback.
- **Added Audio / Dubbed Language Track Selector:** New **Audio** drawer inside the theater player unifying HLS multi-audio tracks (`hls.audioTracks`), embedded MKV/MP4 tracks, and language/dubbed server switching (`Hindi`, `English`, `Tamil`, `Telugu`, `Japanese`, `Dual Audio`, etc.).
- **Smoother 4K Streaming & Reduced Stutter:** Increased `hls.js` 4K buffer limits, enabled TCP `nodelay` and HTTP connection pooling in `cs-proxy`, removed compositing blur layers over active video frames, and skipped unnecessary HUD state re-renders while the HUD is hidden.
- **More Video Servers Returned & Resolved:** Updated `M3u8Helper` to preserve master playlists when `#EXT-X-MEDIA` audio renditions exist, added built-in core extractors (`PixelDrain`, `GoFile`, `HubCloud`, `GDFlix`, `StreamWish`, `VidHide`, `FileLions`, `FileMoon`, `LuluStream`, `Vidmoly`, `MixDrop`, `DoodStream`, `StreamTape`, `Voe`, `Mp4Upload`), added direct media fallback & domain-stem matching in `loadExtractor`, and ensured partial server errors never drop working servers in `RpcDispatcher` / `ParCollections`.
- **Server Filter Chips & Adaptive Quality Picker:** Added quick quality/language filter chips in **Select Stream Source** plus live `hls.levels` quality selection and server counts inside the player's **Sources** drawer.

## [0.2.1] - 2026-12-16

### Fixes & UI Polish
- **Fixed GitHub Actions Release Pipeline:** Fixed stdin EOF drain race in `cs3-runtime` (`Main.kt`) so piped JSON-RPC commands flush all in-flight responses cleanly before process exit during Windows and Linux CI smoke tests, and fixed changelog tag extraction in `.github/workflows/release.yml`.
- **Cleaner System Settings & Extension Engine UX:** Replaced developer-facing JVM terminology in **Settings → System** and **Extensions** with plain-language status while keeping custom overrides tucked behind a collapsed **Developer Overrides** toggle.
- **Minimal Setup Guide & Guide Page:** Redesigned **Quick Setup** and **Guide & Help** with a quiet neutral two-column layout, 3-step live appearance & DNS configurator, and concise reference notes.

## [0.2.0] - 2026-12-16

### Critical Runtime & Installer Fixes
- **Fixed Windows Embedded JVM Startup Crash (`jimage file name is null`):** Stripped Rust `canonicalize()` Windows verbatim `\\?\` UNC prefixes before passing `java.exe`, `cs3-runtime-all.jar`, data/cache paths, and `.cs3` paths to the bundled Temurin Java 21 runtime.
- **Automatic Runtime Self-Healing & Diagnostics:** Added automatic re-extraction fallback, system-Java fallback, and full captured stdout/stderr sidecar diagnostics if startup fails.
- **Restored Multi-Resolution Application & Installer Icons:** Rebuilt standard Windows DIB + PNG `icon.ico` frames (`16x16` through `256x256`), `.icns`, NSIS `installerIcon`, taskbar/window runtime icon assignment, and web favicon.

### New Features
- **Watch Together (Synchronized Group Viewing):**
  - **Internet P2P Rooms (`CS-XXXXXX`):** PeerJS/WebRTC room codes so friends can join across networks without extra setup.
  - **Local Wi-Fi / LAN WebSocket Hub:** Built-in Rust/Axum `/ws/watch-together/{room_code}` hub for low-latency room sync, participant roster, host handoff, live chat, and emoji reactions directly inside the **Watch Together** page and **Theater Video Player** Party HUD.
- **Interactive First-Time Guide & ISP Bypass Center:**
  - Step-by-step onboarding tour on first launch plus a permanent **Guide & Help** section covering extension installation, **1-click Cloudflare (`1.1.1.1`) / AdGuard DNS-over-HTTPS ISP bypass**, per-plugin mirror domain overrides, proxy setup, and keyboard shortcuts.
- **Personalized Recommendations Engine:**
  - **Recommended For You** carousel on Home driven by watch history, favorites affinity, provider recommendations, and catalog ratings, plus fallback **More Like This** recommendations on Details pages.
- **Rich Details, Cast To & Share:**
  - Clickable Genres, Cast & Crew actor profiles, Content Rating & external IDs, Favorites Heart toggle, Share menu, and a **Cast To Device / Player** modal backed by LAN stream proxying (`0.0.0.0:0`).
- **Realtime Plugin Loading & Dynamic Extension Settings:**
  - Installing or importing `.cs3` plugins now initializes the runtime and refreshes Home automatically without restarting.
  - Per-extension **Settings Modal** for overriding provider `mainUrl` mirror domains and configuring dynamic plugin preferences.
- **UI & Customization Upgrades:**
  - **System / Light / Dark / AMOLED / Slate** themes defaulting to OS **System** preference.
  - Collapsible & hideable sidebar (`Expanded` -> `Compact` -> `Hidden`).
  - Cleaner TopBar chrome, Favorites-first Library tab, and expanded Search type filters (**Asian Dramas**, **Cartoons**, **Others**).

---

## [0.1.0] - 2026-12-15

### Initial Release
- Self-contained standalone `.exe`, NSIS, MSI, AppImage, and `.deb` packages bundling the frontend, Rust HTTP/HLS/subtitle proxy, `.cs3` DEX-to-JVM runtime, and minimized `jlink` Java 21 runtime.
- Built-in `hls.js` theater player with 10-second cursor-idle HUD, persistent volume, custom subtitle styling, and external `mpv`/`VLC`/`ffplay` integration.
- Serivia-inspired dark cinema interface, `cloudstreamrepo://` protocol handler, pre-seeded Raghav repository, offline downloads, and JSON backup/restore.
