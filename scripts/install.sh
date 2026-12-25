#!/bin/sh
set -eu

REPO="HazielMagallanes/RoleplayMCP"
if [ -n "${ROLEPLAY_BUNDLE_BASE_URL:-}" ]; then
  BASE_URL="$ROLEPLAY_BUNDLE_BASE_URL"
elif [ -n "${ROLEPLAY_VERSION:-}" ]; then
  BASE_URL="https://github.com/$REPO/releases/download/$ROLEPLAY_VERSION"
else
  BASE_URL="https://github.com/$REPO/releases/latest/download"
fi

OS=$(uname -s)
case "$OS" in
  Linux) PLATFORM="linux" ;;
  Darwin) PLATFORM="darwin" ;;
  *)
    echo "RoleplayMCP installer: unsupported operating system $OS." >&2
    echo "Supported systems are Linux and macOS; on Windows use scripts/install.ps1 in PowerShell." >&2
    exit 1
    ;;
esac

ARCH=$(uname -m)
case "$ARCH" in
  x86_64|amd64) CPU="x64" ;;
  arm64|aarch64) CPU="arm64" ;;
  *)
    echo "RoleplayMCP installer: unsupported architecture $ARCH." >&2
    exit 1
    ;;
esac

TARGET="${PLATFORM}-${CPU}"
if [ -n "${ROLEPLAY_INSTALL_DIR:-}" ]; then
  ROOT="$ROLEPLAY_INSTALL_DIR"
elif [ "$PLATFORM" = "darwin" ]; then
  ROOT="${HOME}/Library/Application Support/RoleplayMCP"
else
  ROOT="${XDG_DATA_HOME:-$HOME/.local/share}/roleplaymcp"
fi
APP_DIR="$ROOT/app"
DATA_DIR="$ROOT/data"
LAUNCHER="$ROOT/bin/roleplaymcp"
LOCAL_BIN_LINK="$HOME/.local/bin/roleplaymcp"
APPLICATIONS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
DESKTOP_FILE="$APPLICATIONS/roleplaymcp.desktop"
APP_BUNDLE="$HOME/Applications/RoleplayMCP.app"
MACOS_DESKTOP_LINK="$HOME/Desktop/RoleplayMCP.app"

desktop_directory() {
  candidate=""
  if command -v xdg-user-dir >/dev/null 2>&1; then
    candidate=$(xdg-user-dir DESKTOP 2>/dev/null || true)
  fi
  if [ -z "$candidate" ] && [ -f "$HOME/.config/user-dirs.dirs" ]; then
    candidate=$(sed -n 's/^XDG_DESKTOP_DIR="\(.*\)"$/\1/p' "$HOME/.config/user-dirs.dirs" 2>/dev/null | tail -n 1 || true)
  fi
  case "$candidate" in
    '$HOME') candidate="$HOME" ;;
    '$HOME/'*) candidate="$HOME/${candidate#'$HOME/'}" ;;
    '${HOME}') candidate="$HOME" ;;
    '${HOME}/'*) candidate="$HOME/${candidate#'${HOME}/'}" ;;
  esac
  candidate=${candidate%/}
  if [ -n "$candidate" ] && [ "$candidate" != "$HOME" ] && [ -d "$candidate" ]; then
    printf '%s\n' "$candidate"
  fi
}

DESKTOP_DIR=""
DESKTOP_LAUNCHER=""
if [ "$PLATFORM" = "linux" ]; then
  DESKTOP_DIR=$(desktop_directory)
  if [ -n "$DESKTOP_DIR" ]; then
    DESKTOP_LAUNCHER="$DESKTOP_DIR/roleplaymcp.desktop"
  fi
fi

UNINSTALL=0
PURGE=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --uninstall) UNINSTALL=1; shift ;;
    --purge) PURGE=1; shift ;;
    *) break ;;
  esac
done

if [ "$UNINSTALL" -eq 1 ]; then
  if [ -x "$APP_DIR/node/bin/node" ] && [ -f "$APP_DIR/scripts/opencode/cli.js" ]; then
    echo "Removing RoleplayMCP from OpenCode and stopping its local database..."
    if ! ROLEPLAY_DATA_DIR="$DATA_DIR" ROLEPLAY_PACKAGED=1 "$APP_DIR/node/bin/node" "$APP_DIR/scripts/opencode/cli.js" uninstall "--data-dir=$DATA_DIR" "$@"; then
      echo "RoleplayMCP uninstall stopped because OpenCode cleanup failed. Quit OpenCode (or pass --force-running) and retry." >&2
      exit 1
    fi
  fi
  rm -rf "$APP_DIR"
  rm -f "$LAUNCHER"
  if [ -L "$LOCAL_BIN_LINK" ]; then
    rm -f "$LOCAL_BIN_LINK"
  fi
  if [ "$PLATFORM" = "linux" ]; then
    rm -f "$DESKTOP_FILE"
    if [ -n "$DESKTOP_LAUNCHER" ]; then
      rm -f "$DESKTOP_LAUNCHER"
    fi
  else
    rm -rf "$APP_BUNDLE"
    if [ -L "$MACOS_DESKTOP_LINK" ]; then
      rm -f "$MACOS_DESKTOP_LINK"
    fi
  fi
  rmdir "$ROOT/bin" 2>/dev/null || true
  if [ "$PURGE" -eq 1 ]; then
    rm -rf "$DATA_DIR"
    rmdir "$ROOT" 2>/dev/null || true
    echo "RoleplayMCP was uninstalled and its local data was deleted."
  else
    echo "RoleplayMCP was uninstalled. Local campaign data was preserved at:"
    echo "  $DATA_DIR"
    echo "Delete that folder manually (or reinstall to keep using it)."
  fi
  exit 0
fi

if command -v sha256sum >/dev/null 2>&1; then
  SHA_COMMAND="sha256sum"
elif command -v shasum >/dev/null 2>&1; then
  SHA_COMMAND="shasum -a 256"
else
  echo "RoleplayMCP installer: sha256sum or shasum is required." >&2
  exit 1
fi
if ! command -v curl >/dev/null 2>&1; then
  echo "RoleplayMCP installer: curl is required." >&2
  exit 1
fi

download() {
  source_url=$1
  destination=$2
  case "$source_url" in
    file://*|http://*|https://*)
      curl -fsSL "$source_url" -o "$destination"
      ;;
    *)
      cp "$source_url" "$destination"
      ;;
  esac
}

TMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/roleplaymcp-install.XXXXXX")
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

ASSET="roleplaymcp-${TARGET}.tar.gz"
echo "Downloading RoleplayMCP for ${TARGET}..."
download "$BASE_URL/$ASSET" "$TMP_DIR/$ASSET"
download "$BASE_URL/$ASSET.sha256" "$TMP_DIR/$ASSET.sha256"
EXPECTED_HASH=$(awk '{print $1}' "$TMP_DIR/$ASSET.sha256")
ACTUAL_HASH=$($SHA_COMMAND "$TMP_DIR/$ASSET" | awk '{print $1}')
if [ "$EXPECTED_HASH" != "$ACTUAL_HASH" ]; then
  echo "RoleplayMCP installer: downloaded archive checksum does not match." >&2
  exit 1
fi

if [ -x "$APP_DIR/node/bin/node" ] && [ -f "$APP_DIR/scripts/opencode/cli.js" ]; then
  ROLEPLAY_DATA_DIR="$DATA_DIR" "$APP_DIR/node/bin/node" "$APP_DIR/scripts/opencode/cli.js" stop >/dev/null 2>&1 || true
fi

mkdir -p "$ROOT" "$DATA_DIR"
mkdir -p "$TMP_DIR/unpacked"
tar -xzf "$TMP_DIR/$ASSET" -C "$TMP_DIR/unpacked"
if [ ! -f "$TMP_DIR/unpacked/scripts/opencode/cli.js" ] || [ ! -x "$TMP_DIR/unpacked/node/bin/node" ]; then
  echo "RoleplayMCP installer: release archive is incomplete." >&2
  exit 1
fi
if [ "$PLATFORM" = "linux" ]; then
  if [ ! -x "$TMP_DIR/unpacked/desktop/RoleplayMCP" ]; then
    echo "RoleplayMCP installer: release archive is missing the desktop app." >&2
    exit 1
  fi
else
  if [ ! -x "$TMP_DIR/unpacked/desktop/RoleplayMCP.app/Contents/MacOS/RoleplayMCP" ]; then
    echo "RoleplayMCP installer: release archive is missing the desktop app." >&2
    exit 1
  fi
fi
rm -rf "$APP_DIR"
mv "$TMP_DIR/unpacked" "$APP_DIR"

BIN_DIR="$ROOT/bin"
mkdir -p "$BIN_DIR"
cat > "$LAUNCHER" <<LAUNCHER_EOF
#!/bin/sh
if [ "\$#" -eq 0 ]; then
  set -- start
fi
ROLEPLAY_DATA_DIR="$DATA_DIR" exec "$APP_DIR/node/bin/node" "$APP_DIR/scripts/opencode/cli.js" "\$@"
LAUNCHER_EOF
chmod +x "$LAUNCHER"
mkdir -p "$HOME/.local/bin"
ln -sf "$LAUNCHER" "$LOCAL_BIN_LINK"

if [ "$PLATFORM" = "linux" ]; then
  mkdir -p "$APPLICATIONS"
  write_desktop_entry() {
    cat > "$1" <<DESKTOP_EOF
[Desktop Entry]
Type=Application
Name=RoleplayMCP
Comment=Local campaign codex and AI roleplay memory
Exec="$APP_DIR/desktop/RoleplayMCP"
Icon=$APP_DIR/desktop/icon.png
Terminal=false
Categories=Game;Utility;
DESKTOP_EOF
    chmod +x "$1"
  }
  write_desktop_entry "$DESKTOP_FILE"
  if [ -n "$DESKTOP_LAUNCHER" ]; then
    mkdir -p "$DESKTOP_DIR"
    write_desktop_entry "$DESKTOP_LAUNCHER"
    if command -v gio >/dev/null 2>&1; then
      gio set "$DESKTOP_LAUNCHER" metadata::trusted true >/dev/null 2>&1 || true
    fi
  fi
else
  rm -rf "$APP_BUNDLE"
  mkdir -p "$HOME/Applications"
  ln -s "$APP_DIR/desktop/RoleplayMCP.app" "$APP_BUNDLE"
  if [ -d "$HOME/Desktop" ]; then
    if [ -e "$MACOS_DESKTOP_LINK" ] && [ ! -L "$MACOS_DESKTOP_LINK" ]; then
      echo "RoleplayMCP installer: skipped Desktop app link because $MACOS_DESKTOP_LINK already exists and is not a symlink." >&2
    else
      rm -f "$MACOS_DESKTOP_LINK"
      ln -s "$APP_DIR/desktop/RoleplayMCP.app" "$MACOS_DESKTOP_LINK"
    fi
  fi
fi

echo "Configuring the local database and OpenCode..."
# TODO(agents): configure additional MCP agents (Claude Code, Codex CLI, Cursor, Windsurf) here.
ROLEPLAY_DATA_DIR="$DATA_DIR" ROLEPLAY_PACKAGED=1 "$APP_DIR/node/bin/node" "$APP_DIR/scripts/opencode/cli.js" setup --data-dir="$DATA_DIR" "$@"

echo
echo "RoleplayMCP is installed."
echo "  App:      $APP_DIR"
echo "  Data:     $DATA_DIR"
echo "  Launcher: $LAUNCHER"
if [ "$PLATFORM" = "linux" ]; then
  echo "  App menu: RoleplayMCP (or run: roleplaymcp start)"
  if [ -n "$DESKTOP_LAUNCHER" ]; then
    echo "  Desktop:  $DESKTOP_LAUNCHER"
  fi
else
  echo "  App:      $APP_BUNDLE"
  if [ -L "$MACOS_DESKTOP_LINK" ]; then
    echo "  Desktop:  $MACOS_DESKTOP_LINK"
  fi
fi
echo "Run 'roleplaymcp start' to open the desktop app, 'roleplaymcp web' for browser hosting, or 'roleplaymcp stop' to stop the database."
