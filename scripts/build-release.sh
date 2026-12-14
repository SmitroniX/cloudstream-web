#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
CS3_DIR="$ROOT_DIR/cs3-runtime"
RESOURCES_DIR="$ROOT_DIR/src-tauri/resources"
JRE_DIR="$RESOURCES_DIR/jre"
TARGET_JAR="$RESOURCES_DIR/cs3-runtime-all.jar"
SOURCE_JAR="$CS3_DIR/build/libs/cs3-runtime-all.jar"
PORTABLE_DIR="$ROOT_DIR/dist-portable/CloudStreamDesktop-linux"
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

echo "==> [2/6] Locating jlink..."
JLINK_BIN="$(find_jlink)"
echo "Using jlink: $JLINK_BIN"

echo "==> [3/6] Generating minimized JRE in src-tauri/resources/jre..."
mkdir -p "$RESOURCES_DIR"
rm -rf "$JRE_DIR"

JLINK_MODULES="java.base,java.logging,java.xml,java.naming,java.net.http,java.sql,java.desktop,jdk.crypto.ec,jdk.unsupported"
"$JLINK_BIN" \
  --add-modules "$JLINK_MODULES" \
  --strip-debug \
  --no-man-pages \
  --no-header-files \
  --compress=zip-6 \
  --output "$JRE_DIR"

echo "==> [4/6] Staging cs3-runtime-all.jar into src-tauri/resources/..."
cp -f "$SOURCE_JAR" "$TARGET_JAR"

echo "==> [5/6] Building frontend and Tauri release binary..."
cd "$ROOT_DIR"
npm run build

INSTALLER_OK=false
if [[ "${SKIP_INSTALLER:-0}" != "1" ]]; then
  echo "Running Tauri bundle build (.deb / .AppImage)..."
  if npx --yes @tauri-apps/cli@2 build --ignore-version-mismatches; then
    INSTALLER_OK=true
  else
    echo "Warning: Tauri bundler failed (AppImage/deb tools may be unavailable). Falling back to cargo build --release." >&2
  fi
fi

if [[ "$INSTALLER_OK" != "true" || ! -f "$RELEASE_BIN" ]]; then
  echo "Running fallback: cargo build --release -p cloudstream-desktop..."
  cargo build --release -p cloudstream-desktop
fi

if [[ ! -f "$RELEASE_BIN" ]]; then
  echo "Error: Release binary not found at $RELEASE_BIN" >&2
  exit 1
fi

echo "==> [6/6] Assembling portable release folder dist-portable/CloudStreamDesktop-linux/..."
rm -rf "$PORTABLE_DIR"
mkdir -p "$PORTABLE_DIR/resources"
cp -f "$RELEASE_BIN" "$PORTABLE_DIR/cloudstream-desktop"
chmod +x "$PORTABLE_DIR/cloudstream-desktop"
cp -f "$TARGET_JAR" "$PORTABLE_DIR/resources/cs3-runtime-all.jar"
cp -a "$JRE_DIR" "$PORTABLE_DIR/resources/jre"

echo ""
echo "=== Release Build Complete ==="
echo "Portable folder : $PORTABLE_DIR"
ls -lh "$PORTABLE_DIR/cloudstream-desktop" "$PORTABLE_DIR/resources/cs3-runtime-all.jar"

if [[ -d "$ROOT_DIR/target/release/bundle" ]]; then
  find "$ROOT_DIR/target/release/bundle" -type f \( -name "*.deb" -o -name "*.AppImage" \) -exec ls -lh {} +
fi
