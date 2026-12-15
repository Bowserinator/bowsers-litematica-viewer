#!/usr/bin/env bash
set -euo pipefail

# Build Windows portable binary and NSIS installer via Tauri v2 in Git Bash
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$REPO_ROOT"

case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) ;;
  *)
    echo "Error: Run this script from Git Bash on Windows." >&2
    exit 1
    ;;
esac

if [[ -d "$HOME/.cargo/bin" ]]; then
  export PATH="$HOME/.cargo/bin:$PATH"
fi
if [[ -n "${USERPROFILE:-}" ]] && command -v cygpath >/dev/null 2>&1; then
  CARGO_WIN_BIN="$(cygpath -u "$USERPROFILE")/.cargo/bin"
  if [[ -d "$CARGO_WIN_BIN" ]]; then
    export PATH="$CARGO_WIN_BIN:$PATH"
  fi
fi

for cmd in node npm cargo rustc; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: Required command '$cmd' not found on PATH." >&2
    exit 1
  fi
done

RUST_HOST="$(rustc -vV | sed -n 's/^host: //p')"
if [[ "$RUST_HOST" != *-pc-windows-msvc ]]; then
  echo "Warning: Tauri on Windows expects an MSVC Rust target (current host: ${RUST_HOST:-unknown})." >&2
fi

export MSYS_NO_PATHCONV=1
export MSYS2_ARG_CONV_EXCL="*"

npm ci
cargo build --release --manifest-path src-tauri/Cargo.toml -p litematic-thumbnailer
npx tauri build --config src-tauri/tauri.thumbnails.conf.json --bundles "${TAURI_BUNDLES:-nsis}" "$@"

echo "Windows executable created under src-tauri/target/release/"
echo "NSIS installer created under src-tauri/target/release/bundle/nsis/"
echo "Explorer thumbnails for .litematic files are registered by the installer"
echo "Optional per-user file associations are available in packaging/windows/file-associations.reg"
