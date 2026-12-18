#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
CS3_DIR="$ROOT_DIR/cs3-runtime"
SOURCE_JAR="$CS3_DIR/build/libs/cs3-runtime-all.jar"
STAGE_DIR="$ROOT_DIR/target/runtime-stage"
STAGE_JRE_DIR="$STAGE_DIR/jre"
STAGE_JAR="$STAGE_DIR/cs3-runtime-all.jar"
RESOURCES_DIR="$ROOT_DIR/src-tauri/resources"
EMBEDDED_ZIP="$ROOT_DIR/src-tauri/embedded-runtime.zip"
PORTABLE_ROOT="$ROOT_DIR/dist-portable"
LEGACY_PORTABLE_DIR="$PORTABLE_ROOT/CloudStreamDesktop-linux"
PORTABLE_BIN="$PORTABLE_ROOT/CloudStreamDesktop"
RELEASE_BIN="$ROOT_DIR/target/release/cloudstream-desktop"

find_jlink() {
  local candidates=()
  if [[ -n "${JAVA_HOME:-}" && -x "$JAVA_HOME/bin/jlink" ]]; then
    candidates+=("$JAVA_HOME/bin/jlink")
  fi

  if command -v jlink >/dev/null 2>&1; then
    candidates+=("$(command -v jlink)")
  fi

  for candidate in /usr/lib/jvm/*/bin/jlink /opt/java/*/bin/jlink; do
    if [[ -x "$candidate" ]]; then
      candidates+=("$candidate")
    fi
  done

  for candidate in "${candidates[@]}"; do
    local jdk_home
    jdk_home="$(cd "$(dirname "$candidate")/.." && pwd)"
    if [[ -d "$jdk_home/jmods" ]]; then
      echo "$candidate"
      return 0
    fi
  done

  for candidate in "${candidates[@]}"; do
    if [[ -x "$candidate" ]]; then
      echo "$candidate"
      return 0
    fi
  done

  echo "Error: Could not locate jlink. Install a JDK (17+) or set JAVA_HOME." >&2
  return 1
}

echo "==> [1/6] Building cs3-runtime fatJar..."
(
  cd "$CS3_DIR"
  chmod +x gradlew
  ./gradlew fatJar
)

if [[ ! -f "$SOURCE_JAR" ]]; then
  echo "Error: Expected fatJar at $SOURCE_JAR was not produced." >&2
  exit 1
fi

echo "==> [2/6] Staging minimized JRE and cs3-runtime-all.jar in target/runtime-stage/..."
JLINK_BIN="$(find_jlink)"
echo "Using jlink: $JLINK_BIN"

rm -rf "$STAGE_DIR"
mkdir -p "$STAGE_DIR"

JLINK_MODULES="java.base,java.logging,java.xml,java.naming,java.net.http,java.sql,java.desktop,java.instrument,jdk.crypto.ec,jdk.dynalink,jdk.unsupported,jdk.zipfs"
"$JLINK_BIN" \
  --add-modules "$JLINK_MODULES" \
  --strip-debug \
  --no-man-pages \
  --no-header-files \
  --compress=zip-6 \
  --output "$STAGE_JRE_DIR"

if ! "$STAGE_JRE_DIR/bin/java" --list-modules | grep -Eq '^jdk\.zipfs(@|$)'; then
  echo "Error: Staged JRE at $STAGE_JRE_DIR is missing required module 'jdk.zipfs'." >&2
  exit 1
fi

cp -f "$SOURCE_JAR" "$STAGE_JAR"

echo "==> [3/6] Creating src-tauri/embedded-runtime.zip and cleaning stale loose resources..."
rm -rf "$RESOURCES_DIR/jre" "$RESOURCES_DIR/cs3-runtime-all.jar"
rm -f "$EMBEDDED_ZIP"

if command -v zip >/dev/null 2>&1; then
  (
    cd "$STAGE_DIR"
    zip -qr -9 "$EMBEDDED_ZIP" .
  )
elif command -v python3 >/dev/null 2>&1; then
  python3 - "$STAGE_DIR" "$EMBEDDED_ZIP" <<'PY'
import os, sys, zipfile
stage_dir, out_zip = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for root, _, files in os.walk(stage_dir):
        for name in sorted(files):
            full_path = os.path.join(root, name)
            rel_path = os.path.relpath(full_path, stage_dir)
            zf.write(full_path, rel_path)
PY
else
  echo "Error: Neither 'zip' nor 'python3' is available to build $EMBEDDED_ZIP." >&2
  exit 1
fi

if [[ ! -f "$EMBEDDED_ZIP" ]]; then
  echo "Error: Expected embedded runtime archive at $EMBEDDED_ZIP was not created." >&2
  exit 1
fi

echo "==> [4/6] Building frontend (npm run build)..."
cd "$ROOT_DIR"
npm run build

echo "==> [5/6] Building standalone Tauri binary (--features custom-protocol,embed-runtime)..."
INSTALLER_OK=false
if [[ "${SKIP_INSTALLER:-0}" != "1" ]]; then
  echo "Running Tauri bundle build (.deb / .AppImage)..."
  if npx --yes @tauri-apps/cli@2 build --features "custom-protocol,embed-runtime" --ignore-version-mismatches; then
    INSTALLER_OK=true
  else
    echo "Warning: Tauri bundler failed (AppImage/deb tools may be unavailable). Falling back to cargo build --release." >&2
  fi
fi

if [[ "$INSTALLER_OK" != "true" || ! -f "$RELEASE_BIN" ]]; then
  echo "Running fallback: cargo build --release -p cloudstream-desktop --features custom-protocol,embed-runtime..."
  cargo build --release -p cloudstream-desktop --features "custom-protocol,embed-runtime"
fi

if [[ ! -f "$RELEASE_BIN" ]]; then
  echo "Error: Release binary not found at $RELEASE_BIN" >&2
  exit 1
fi

echo "==> [6/6] Packaging single-file portable binary dist-portable/CloudStreamDesktop..."
rm -rf "$LEGACY_PORTABLE_DIR"
if [[ -d "$PORTABLE_BIN" ]]; then
  rm -rf "$PORTABLE_BIN"
fi
mkdir -p "$PORTABLE_ROOT"
cp -f "$RELEASE_BIN" "$PORTABLE_BIN"
chmod +x "$PORTABLE_BIN"

echo ""
echo "=== Single-File Release Build Complete ==="
ls -lh "$EMBEDDED_ZIP" "$PORTABLE_BIN"

if [[ -d "$ROOT_DIR/target/release/bundle" ]]; then
  find "$ROOT_DIR/target/release/bundle" -type f \( -name "*.deb" -o -name "*.AppImage" \) -exec ls -lh {} +
fi
