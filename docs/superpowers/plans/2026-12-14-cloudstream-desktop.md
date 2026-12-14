# CloudStream Desktop Implementation Plan

> **For agentic workers:** Executed via `/swarm` parallel workers (`rust-core`, `cs3-runtime`, `tauri-shell`, `desktop-ui`, `verifier`) with disjoint file ownership.

**Goal:** Build a cross-platform Windows & Linux CloudStream desktop client in Rust (Tauri v2) supporting existing `.cs3` extensions via an isolated JVM sidecar and local Rust streaming proxy.

**Architecture:** Rust workspace (`cs-core`, `cs-proxy`, `cs-bridge`, `src-tauri`) + Vite/React/TS frontend (`src/`) + self-contained Gradle-wrapped Kotlin JVM sidecar (`cs3-runtime/`) communicating over NDJSON JSON-RPC 2.0 (documented in `docs/ipc-protocol.md`).

**Tech Stack:** Rust 1.93 / Tauri v2 / Axum / Tokio / Reqwest / Rusqlite (bundled) / React 19 / TypeScript / Tailwind v4 / HLS.js / Kotlin JVM / Gradle Wrapper / `de.femtopedia.dex2jar:dex-translator:2.4.39` / ASM 9.11.1.

**Spec:** `docs/superpowers/specs/2026-12-14-cloudstream-desktop-design.md`

## Global Constraints
- Target OS: Windows (`x86_64-pc-windows-msvc`) and Linux (`x86_64-unknown-linux-gnu`).
- All JSON across Rust <-> TypeScript <-> JVM uses `camelCase` field names per `docs/ipc-protocol.md`.
- `rusqlite` must use `bundled` feature.
- Subprocesses spawned on Windows must pass `CREATE_NO_WINDOW` (`0x08000000`).
- `cs-proxy` binds strictly to `127.0.0.1:0`.
- JVM `cs3-runtime` must redirect `System.out` to `System.err` before loading any plugin.

## Review Focus
1. Plugin `println()` corrupting JSON-RPC NDJSON stdout -> verified by `System.setOut(System.err)` test and bridge stress test.
2. `.cs3` relative URLs, missing headers, or nested master HLS playlists -> verified by `cs-proxy` m3u8 rewrite tests.
3. Non-UTF8 SRT/ASS subtitle encoding & timestamp conversion -> verified by `cs-proxy` subtitle conversion tests.
4. Corrupt or invalid `.cs3` zip / missing `manifest.json` -> verified by `cs-core` & `cs3-runtime` negative tests.
5. Windows console window flashing or zombie JVM sidecar on exit -> verified by `cs-bridge` `Drop` + `CREATE_NO_WINDOW`.

---

## Tasks & Ownership
- **Worker `rust-core`**: `crates/cs-core/**`, `crates/cs-proxy/**`
- **Worker `cs3-runtime`**: `cs3-runtime/**`, `crates/cs-bridge/**`
- **Worker `tauri-shell`**: `src-tauri/**`, `.github/workflows/build.yml`
- **Worker `desktop-ui`**: `src/**`, `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `postcss.config.*`, `tailwind.config.*`
- **Worker `verifier`**: End-to-end build and test verification across all components.
