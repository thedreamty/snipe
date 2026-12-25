#!/usr/bin/env bash
set -euo pipefail

# SNIPE Linux Desktop Client Installer (no root required)
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/thedreamty/snipe/main/scripts/install-client.sh | bash
#   curl -fsSL ... | bash -s -- --repo owner/snipe
#   curl -fsSL ... | bash -s -- --uninstall

REPO="thedreamty/snipe"
UNINSTALL=0

while [ $# -gt 0 ]; do
  case "$1" in
    --repo)
      shift
      [ $# -gt 0 ] || { echo "Error: --repo requires owner/repo" >&2; exit 1; }
      REPO="$1"
      ;;
    --uninstall)
      UNINSTALL=1
      ;;
    -h|--help)
      cat <<'EOF'
SNIPE Linux Desktop Installer

Options:
  --repo owner/repo   GitHub repository to download releases from (default: thedreamty/snipe)
  --uninstall         Remove SNIPE client files (keeps your saved settings)
  -h, --help          Show this help
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
  shift
done

APP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/snipe"
BIN_DIR="$HOME/.local/bin"
BIN_LINK="$BIN_DIR/snipe"
APPIMAGE_PATH="$APP_DIR/SNIPE.AppImage"
RAW_BIN_PATH="$APP_DIR/snipe"
APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
DESKTOP_FILE="$APPS_DIR/snipe.desktop"
AUTOSTART_FILE="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/snipe.desktop"
ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/128x128/apps"
ICON_PATH="$ICON_DIR/snipe.png"
CONFIG_PATH="${XDG_CONFIG_HOME:-$HOME/.config}/io.github.thedreamty.snipe/config.json"

refresh_caches() {
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true
  fi
  if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f -t "${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor" >/dev/null 2>&1 || true
  fi
}

if [ "$UNINSTALL" -eq 1 ]; then
  echo "Uninstalling SNIPE..."
  rm -rf "$APP_DIR"
  rm -f "$BIN_LINK" "$DESKTOP_FILE" "$AUTOSTART_FILE" "$ICON_PATH"
  refresh_caches
  echo "Removed SNIPE application files."
  if [ -f "$CONFIG_PATH" ]; then
    echo "Your saved settings were kept at: $CONFIG_PATH"
  fi
  exit 0
fi

for cmd in curl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: '$cmd' is required. Please install it first." >&2
    exit 1
  fi
done

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) ;;
  *)
    echo "Error: Unsupported architecture '$ARCH'. Prebuilt Linux releases currently support x86_64." >&2
    exit 1
    ;;
esac

echo "Checking latest release for $REPO..."
API_URL="https://api.github.com/repos/${REPO}/releases/latest"
RELEASE_JSON="$(curl -fsSL -H "User-Agent: snipe-installer" "$API_URL")" || {
  echo "Error: Failed to fetch release info from $API_URL" >&2
  exit 1
}

find_asset_url() {
  local kind="$1"
  if command -v python3 >/dev/null 2>&1; then
    printf '%s' "$RELEASE_JSON" | python3 -c '
import json, sys
kind = sys.argv[1]
data = json.load(sys.stdin)
for a in data.get("assets", []):
    name = a.get("name", "").lower()
    if kind == "appimage" and name.endswith(".appimage"):
        print(a["browser_download_url"])
        break
    if kind == "tar" and name.endswith(".tar.gz") and "linux" in name:
        print(a["browser_download_url"])
        break
' "$kind"
  elif command -v jq >/dev/null 2>&1; then
    if [ "$kind" = "appimage" ]; then
      printf '%s' "$RELEASE_JSON" | jq -r '.assets[] | select(.name | ascii_downcase | endswith(".appimage")) | .browser_download_url' | head -n 1
    else
      printf '%s' "$RELEASE_JSON" | jq -r '.assets[] | select(.name | ascii_downcase | (contains("linux") and endswith(".tar.gz"))) | .browser_download_url' | head -n 1
    fi
  else
    if [ "$kind" = "appimage" ]; then
      printf '%s' "$RELEASE_JSON" | grep -oE '"browser_download_url"[[:space:]]*:[[:space:]]*"[^"]+\.AppImage"' | head -n 1 | sed -E 's/.*"([^"]+)"$/\1/'
    else
      printf '%s' "$RELEASE_JSON" | grep -oE '"browser_download_url"[[:space:]]*:[[:space:]]*"[^"]*linux[^"]*\.tar\.gz"' | head -n 1 | sed -E 's/.*"([^"]+)"$/\1/'
    fi
  fi
}

APPIMAGE_URL="$(find_asset_url appimage || true)"
TAR_URL="$(find_asset_url tar || true)"

mkdir -p "$APP_DIR" "$BIN_DIR" "$APPS_DIR" "$ICON_DIR"

has_fuse2() {
  if [ -e /usr/lib/libfuse.so.2 ] || [ -e /usr/lib64/libfuse.so.2 ] || [ -e /usr/lib/x86_64-linux-gnu/libfuse.so.2 ]; then
    return 0
  fi
  if command -v ldconfig >/dev/null 2>&1; then
    ldconfig -p 2>/dev/null | grep -q 'libfuse\.so\.2' && return 0
  fi
  return 1
}

check_elf() {
  local f="$1"
  local magic
  magic="$(od -An -tx1 -N4 "$f" 2>/dev/null | tr -d ' \n' || true)"
  [ "$magic" = "7f454c46" ]
}

if [ -n "$APPIMAGE_URL" ]; then
  echo "Downloading SNIPE AppImage..."
  TMP_FILE="${APPIMAGE_PATH}.tmp"
  rm -f "$TMP_FILE"
  curl -fL --progress-bar -H "User-Agent: snipe-installer" -o "$TMP_FILE" "$APPIMAGE_URL"
  if ! check_elf "$TMP_FILE"; then
    rm -f "$TMP_FILE"
    echo "Error: Downloaded file is not a valid Linux executable." >&2
    exit 1
  fi
  chmod 0755 "$TMP_FILE"
  mv -f "$TMP_FILE" "$APPIMAGE_PATH"

  if has_fuse2; then
    cat > "$BIN_LINK" <<EOF
#!/usr/bin/env bash
exec "$APPIMAGE_PATH" "\$@"
EOF
  else
    echo "Note: libfuse2 not detected — enabling APPIMAGE_EXTRACT_AND_RUN=1 automatically."
    cat > "$BIN_LINK" <<EOF
#!/usr/bin/env bash
export APPIMAGE_EXTRACT_AND_RUN=1
exec "$APPIMAGE_PATH" "\$@"
EOF
  fi
  chmod 0755 "$BIN_LINK"
elif [ -n "$TAR_URL" ]; then
  echo "Downloading SNIPE Linux archive..."
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "$TMP_DIR"' EXIT
  curl -fL --progress-bar -H "User-Agent: snipe-installer" -o "$TMP_DIR/snipe.tar.gz" "$TAR_URL"
  tar -xzf "$TMP_DIR/snipe.tar.gz" -C "$TMP_DIR"
  FOUND_BIN="$(find "$TMP_DIR" -maxdepth 3 -type f -name snipe | head -n 1 || true)"
  if [ -z "$FOUND_BIN" ] || ! check_elf "$FOUND_BIN"; then
    echo "Error: Valid 'snipe' binary not found in archive." >&2
    exit 1
  fi
  cp -f "$FOUND_BIN" "${RAW_BIN_PATH}.tmp"
  chmod 0755 "${RAW_BIN_PATH}.tmp"
  mv -f "${RAW_BIN_PATH}.tmp" "$RAW_BIN_PATH"
  ln -sf "$RAW_BIN_PATH" "$BIN_LINK"
else
  echo "Error: No Linux AppImage or tar.gz asset found in the latest release of $REPO." >&2
  exit 1
fi

ICON_URL="https://raw.githubusercontent.com/${REPO}/main/desktop/src-tauri/icons/128x128.png"
curl -fsSL -o "$ICON_PATH" "$ICON_URL" >/dev/null 2>&1 || true

cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=SNIPE
Comment=Minimalist self-hosted meme delivery client
Exec=$BIN_LINK
Icon=snipe
Terminal=false
Categories=Utility;Network;
StartupWMClass=snipe
EOF

refresh_caches

echo ""
echo "SNIPE installed successfully!"
echo "  Binary:   $BIN_LINK"
echo "  Shortcut: $DESKTOP_FILE"
case ":$PATH:" in
  *":$BIN_DIR:"*) echo "Run 'snipe' or launch SNIPE from your app menu." ;;
  *) echo "Launch SNIPE from your app menu (or add $BIN_DIR to PATH)." ;;
esac
