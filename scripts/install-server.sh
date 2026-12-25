#!/usr/bin/env bash
set -euo pipefail

# SNIPE interactive Linux server installer / updater
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/thedreamty/snipe/main/scripts/install-server.sh | sudo bash

REPO_URL="${SNIPE_REPO_URL:-https://github.com/thedreamty/snipe.git}"
INSTALL_DIR="/opt/snipe"
SRC_DIR="${INSTALL_DIR}/src"
DATA_DIR="${INSTALL_DIR}/data"
WEB_DIR="${INSTALL_DIR}/web"
BIN_PATH="${INSTALL_DIR}/snipe-server"
ENV_FILE="${INSTALL_DIR}/snipe.env"
SERVICE_FILE="/etc/systemd/system/snipe.service"

BOLD="\033[1m"
DIM="\033[2m"
GREEN="\033[32m"
YELLOW="\033[33m"
RED="\033[31m"
RESET="\033[0m"

info()  { printf "${BOLD}[SNIPE]${RESET} %s\n" "$*"; }
ok()    { printf "${GREEN}[OK]${RESET} %s\n" "$*"; }
warn()  { printf "${YELLOW}[WARN]${RESET} %s\n" "$*"; }
die()   { printf "${RED}[ERROR]${RESET} %s\n" "$*" >&2; exit 1; }

prompt() {
  local label="$1"
  local default="${2:-}"
  local reply=""
  if [[ -n "$default" ]]; then
    printf "%s [%s]: " "$label" "$default" >/dev/tty
  else
    printf "%s: " "$label" >/dev/tty
  fi
  read -r reply </dev/tty || true
  if [[ -z "$reply" ]]; then
    printf "%s" "$default"
  else
    printf "%s" "$reply"
  fi
}

confirm() {
  local label="$1"
  local default="${2:-Y}"
  local hint="[Y/n]"
  [[ "$default" == "N" || "$default" == "n" ]] && hint="[y/N]"
  local reply=""
  printf "%s %s: " "$label" "$hint" >/dev/tty
  read -r reply </dev/tty || true
  reply="${reply:-$default}"
  [[ "$reply" =~ ^[Yy]$ ]]
}

if [[ "${EUID}" -ne 0 ]]; then
  die "Run as root (sudo bash)."
fi

if [[ ! -r /dev/tty ]]; then
  die "Interactive terminal (/dev/tty) is required."
fi

# Detect package manager
PKG_MGR=""
if command -v apt-get >/dev/null 2>&1; then
  PKG_MGR="apt"
elif command -v dnf >/dev/null 2>&1; then
  PKG_MGR="dnf"
elif command -v yum >/dev/null 2>&1; then
  PKG_MGR="yum"
elif command -v pacman >/dev/null 2>&1; then
  PKG_MGR="pacman"
else
  die "Unsupported Linux distribution (need apt, dnf, yum, or pacman)."
fi

printf "\n${BOLD}========================================${RESET}\n"
printf "${BOLD}   SNIPE Server Installer (Linux)       ${RESET}\n"
printf "${BOLD}========================================${RESET}\n\n"

MODE="install"
if [[ -f "$BIN_PATH" && -f "$ENV_FILE" ]]; then
  info "Existing SNIPE installation detected at ${INSTALL_DIR}."
  printf "  1) Quick update (rebuild code, keep config & data)\n" >/dev/tty
  printf "  2) Reconfigure (change domain, port, limits, proxy)\n" >/dev/tty
  CHOICE="$(prompt "Choose action" "1")"
  if [[ "$CHOICE" == "1" ]]; then
    MODE="update"
  else
    MODE="reconfigure"
  fi
  echo
fi

# Load existing env defaults when reconfiguring/updating
DOMAIN=""
PROXY="none"
PORT="8090"
MAX_UPLOAD_MB="25"
MAX_TOTAL_MB="4096"
INSTALL_MEDIA_TOOLS="Y"

if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  source "$ENV_FILE" || true
  if [[ -n "${SNIPE_ADDR:-}" ]]; then
    PORT="${SNIPE_ADDR##*:}"
  fi
  MAX_UPLOAD_MB="${SNIPE_MAX_UPLOAD_MB:-$MAX_UPLOAD_MB}"
  MAX_TOTAL_MB="${SNIPE_MAX_TOTAL_STORAGE_MB:-$MAX_TOTAL_MB}"
  DOMAIN="${SNIPE_DOMAIN:-}"
fi

if [[ "$MODE" != "update" ]]; then
  DOMAIN="$(prompt "Domain (leave empty for IP-only / existing proxy)" "$DOMAIN")"
  DOMAIN="${DOMAIN#https://}"
  DOMAIN="${DOMAIN#http://}"
  DOMAIN="${DOMAIN%%/*}"

  if [[ -n "$DOMAIN" ]]; then
    printf "\nReverse proxy:\n" >/dev/tty
    printf "  1) Caddy (recommended, automatic HTTPS)\n" >/dev/tty
    printf "  2) Nginx (HTTP config, run certbot yourself for HTTPS)\n" >/dev/tty
    printf "  3) None (I manage my own proxy)\n" >/dev/tty
    PCHOICE="$(prompt "Select proxy" "1")"
    case "$PCHOICE" in
      1) PROXY="caddy" ;;
      2) PROXY="nginx" ;;
      *) PROXY="none" ;;
    esac
  fi

  while true; do
    PORT="$(prompt "Internal listen port" "$PORT")"
    if [[ "$PORT" =~ ^[0-9]+$ ]] && (( PORT >= 1024 && PORT <= 65535 )); then
      break
    fi
    warn "Enter a valid port between 1024 and 65535."
  done

  while true; do
    MAX_UPLOAD_MB="$(prompt "Max single upload size (MB)" "$MAX_UPLOAD_MB")"
    if [[ "$MAX_UPLOAD_MB" =~ ^[0-9]+$ ]] && (( MAX_UPLOAD_MB >= 1 && MAX_UPLOAD_MB <= 1024 )); then
      break
    fi
    warn "Enter a number between 1 and 1024."
  done

  while true; do
    MAX_TOTAL_MB="$(prompt "Max total vault storage (MB)" "$MAX_TOTAL_MB")"
    if [[ "$MAX_TOTAL_MB" =~ ^[0-9]+$ ]] && (( MAX_TOTAL_MB >= 64 && MAX_TOTAL_MB <= 1048576 )); then
      break
    fi
    warn "Enter a number between 64 and 1048576."
  done

  if confirm "Install ffmpeg & yt-dlp (video thumbnails, trimming, loudness, URL import)?" "Y"; then
    INSTALL_MEDIA_TOOLS="Y"
  else
    INSTALL_MEDIA_TOOLS="N"
  fi

  printf "\n${BOLD}Summary:${RESET}\n" >/dev/tty
  printf "  Install dir : %s\n" "$INSTALL_DIR" >/dev/tty
  printf "  Domain      : %s\n" "${DOMAIN:-<none / IP-only>}" >/dev/tty
  printf "  Proxy       : %s\n" "$PROXY" >/dev/tty
  printf "  Listen addr : %s:%s\n" "$([[ -n "$DOMAIN" && "$PROXY" != "none" ]] && echo "127.0.0.1" || echo "0.0.0.0")" "$PORT" >/dev/tty
  printf "  Max upload  : %s MB\n" "$MAX_UPLOAD_MB" >/dev/tty
  printf "  Max storage : %s MB\n" "$MAX_TOTAL_MB" >/dev/tty
  printf "  ffmpeg+ytdlp: %s\n\n" "$INSTALL_MEDIA_TOOLS" >/dev/tty

  if ! confirm "Proceed?" "Y"; then
    info "Cancelled."
    exit 0
  fi
fi

# Check memory / swap for Rust release compilation
MEM_KB="$(awk '/MemTotal/ {print $2}' /proc/meminfo)"
SWAP_KB="$(awk '/SwapTotal/ {print $2}' /proc/meminfo)"
MEM_MB=$(( MEM_KB / 1024 ))
TOTAL_MB=$(( (MEM_KB + SWAP_KB) / 1024 ))

BUILD_JOBS=""
if (( MEM_MB < 3072 )); then
  BUILD_JOBS="1"
  info "Detected ${MEM_MB} MB RAM — will compile with CARGO_BUILD_JOBS=1."
fi

if (( TOTAL_MB < 2048 )) && [[ ! -f /swapfile ]]; then
  warn "Total RAM + swap is ${TOTAL_MB} MB (Rust build may run out of memory)."
  if confirm "Create a 2 GB /swapfile now?" "Y"; then
    fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
    swapon /swapfile
    grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
    ok "2 GB swap enabled."
  fi
fi

# Install system packages
info "Installing base system packages (${PKG_MGR})..."
case "$PKG_MGR" in
  apt)
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y -qq build-essential pkg-config libssl-dev sqlite3 curl git ca-certificates
    if [[ "$INSTALL_MEDIA_TOOLS" == "Y" ]]; then
      apt-get install -y -qq ffmpeg
    fi
    ;;
  dnf|yum)
    "$PKG_MGR" install -y gcc gcc-c++ make pkgconfig openssl-devel sqlite curl git ca-certificates
    if [[ "$INSTALL_MEDIA_TOOLS" == "Y" ]]; then
      "$PKG_MGR" install -y ffmpeg || warn "ffmpeg package not found — install RPM Fusion or skip."
    fi
    ;;
  pacman)
    pacman -Sy --noconfirm --needed base-devel pkgconf openssl sqlite curl git ca-certificates
    if [[ "$INSTALL_MEDIA_TOOLS" == "Y" ]]; then
      pacman -S --noconfirm --needed ffmpeg
    fi
    ;;
esac

if [[ "$INSTALL_MEDIA_TOOLS" == "Y" ]] && ! command -v yt-dlp >/dev/null 2>&1; then
  info "Installing yt-dlp..."
  curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
  chmod a+rx /usr/local/bin/yt-dlp
  ok "yt-dlp installed."
fi

# Install Rust toolchain if missing
if [[ -f "$HOME/.cargo/env" ]]; then
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi
if ! command -v cargo >/dev/null 2>&1; then
  info "Installing Rust toolchain..."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
  ok "Rust installed ($(rustc --version))."
fi

# Install Node.js 22 & pnpm if missing
if ! command -v node >/dev/null 2>&1 || (( $(node -v | sed 's/v//' | cut -d. -f1) < 20 )); then
  info "Installing Node.js 22..."
  if [[ "$PKG_MGR" == "apt" ]]; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
    apt-get install -y -qq nodejs
  elif [[ "$PKG_MGR" == "dnf" || "$PKG_MGR" == "yum" ]]; then
    curl -fsSL https://rpm.nodesource.com/setup_22.x | bash - >/dev/null
    "$PKG_MGR" install -y nodejs
  else
    pacman -S --noconfirm --needed nodejs npm
  fi
fi

if ! command -v pnpm >/dev/null 2>&1; then
  info "Installing pnpm..."
  npm install -g pnpm >/dev/null
fi

# Ensure system user & directories
if ! id snipe >/dev/null 2>&1; then
  useradd --system --home-dir "$INSTALL_DIR" --shell /usr/sbin/nologin snipe
fi
mkdir -p "$DATA_DIR" "$WEB_DIR"

# Clone or update repository
if [[ -d "${SRC_DIR}/.git" ]]; then
  info "Updating repository in ${SRC_DIR}..."
  git -C "$SRC_DIR" fetch origin
  git -C "$SRC_DIR" pull --ff-only
else
  info "Cloning SNIPE repository into ${SRC_DIR}..."
  if [[ -d "$SRC_DIR" ]]; then
    warn "${SRC_DIR} exists without .git — backing up to ${SRC_DIR}.bak"
    mv "$SRC_DIR" "${SRC_DIR}.bak.$(date +%s)"
  fi
  git clone "$REPO_URL" "$SRC_DIR"
fi

# Build web frontend
info "Building web frontend..."
cd "${SRC_DIR}/web"
VITE_DEFAULT_SERVER_URL="" pnpm install --frozen-lockfile || VITE_DEFAULT_SERVER_URL="" pnpm install
VITE_DEFAULT_SERVER_URL="" pnpm build
rm -rf "${WEB_DIR:?}/"*
cp -r "${SRC_DIR}/web/dist/"* "$WEB_DIR/"
chown -R snipe:snipe "$WEB_DIR" "$DATA_DIR"
ok "Web frontend built."

# Build server binary
info "Building snipe-server (release) — this may take a few minutes..."
cd "${SRC_DIR}/server"
if [[ -n "$BUILD_JOBS" ]]; then
  CARGO_BUILD_JOBS="$BUILD_JOBS" cargo build --release
else
  cargo build --release
fi
ok "Backend built."

# Stop existing service before replacing binary
if systemctl is-active --quiet snipe 2>/dev/null; then
  systemctl stop snipe
fi
cp "${SRC_DIR}/server/target/release/snipe-server" "$BIN_PATH"
chmod 755 "$BIN_PATH"

# Write env & systemd service on install or reconfigure
if [[ "$MODE" != "update" ]]; then
  BIND_ADDR="0.0.0.0:${PORT}"
  ALLOWED_ORIGINS=""
  if [[ -n "$DOMAIN" ]]; then
    if [[ "$PROXY" != "none" ]]; then
      BIND_ADDR="127.0.0.1:${PORT}"
    fi
    ALLOWED_ORIGINS="https://${DOMAIN},http://tauri.localhost,https://tauri.localhost,tauri://localhost"
  fi

  cat > "$ENV_FILE" <<EOF
SNIPE_DOMAIN=${DOMAIN}
SNIPE_ADDR=${BIND_ADDR}
SNIPE_DATA_DIR=${DATA_DIR}
SNIPE_STATIC_DIR=${WEB_DIR}
SNIPE_MAX_UPLOAD_MB=${MAX_UPLOAD_MB}
SNIPE_MAX_TOTAL_STORAGE_MB=${MAX_TOTAL_MB}
SNIPE_ALLOWED_ORIGINS=${ALLOWED_ORIGINS}
RUST_LOG=snipe_server=info,tower_http=info
EOF
  chown root:snipe "$ENV_FILE"
  chmod 640 "$ENV_FILE"

  cat > "$SERVICE_FILE" <<EOF
[Unit]
Description=SNIPE Meme Delivery Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=snipe
Group=snipe
WorkingDirectory=${INSTALL_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=${BIN_PATH}
Restart=on-failure
RestartSec=3

NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=${DATA_DIR}
CapabilityBoundingSet=

[Install]
WantedBy=multi-user.target
EOF

  # Configure reverse proxy if requested
  if [[ -n "$DOMAIN" && "$PROXY" == "caddy" ]]; then
    if ! command -v caddy >/dev/null 2>&1; then
      info "Installing Caddy..."
      case "$PKG_MGR" in
        apt)
          apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https curl
          curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
          curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
          apt-get update -qq
          apt-get install -y -qq caddy
          ;;
        dnf|yum)
          "$PKG_MGR" install -y caddy || warn "Install Caddy manually."
          ;;
        pacman)
          pacman -S --noconfirm --needed caddy
          ;;
      esac
    fi

    if command -v caddy >/dev/null 2>&1; then
      mkdir -p /etc/caddy
      touch /etc/caddy/Caddyfile
      if ! grep -qF "$DOMAIN" /etc/caddy/Caddyfile; then
        cat >> /etc/caddy/Caddyfile <<EOF

${DOMAIN} {
    request_body {
        max_size $(( MAX_UPLOAD_MB + 5 ))MB
    }
    reverse_proxy 127.0.0.1:${PORT}
}
EOF
        ok "Added ${DOMAIN} to /etc/caddy/Caddyfile."
      else
        warn "${DOMAIN} already present in /etc/caddy/Caddyfile — leaving unchanged."
      fi
      systemctl enable --now caddy
      systemctl reload caddy || systemctl restart caddy
    fi
  elif [[ -n "$DOMAIN" && "$PROXY" == "nginx" ]]; then
    if ! command -v nginx >/dev/null 2>&1; then
      info "Installing Nginx..."
      case "$PKG_MGR" in
        apt) apt-get install -y -qq nginx ;;
        dnf|yum) "$PKG_MGR" install -y nginx ;;
        pacman) pacman -S --noconfirm --needed nginx ;;
      esac
    fi

    NGINX_CONF=""
    if [[ -d /etc/nginx/sites-available ]]; then
      NGINX_CONF="/etc/nginx/sites-available/snipe.conf"
    else
      NGINX_CONF="/etc/nginx/conf.d/snipe.conf"
    fi

    cat > "$NGINX_CONF" <<EOF
server {
    listen 80;
    server_name ${DOMAIN};
    client_max_body_size $(( MAX_UPLOAD_MB + 5 ))M;

    location / {
        proxy_pass http://127.0.0.1:${PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 86400;
    }
}
EOF
    if [[ -d /etc/nginx/sites-enabled ]]; then
      ln -sf "$NGINX_CONF" /etc/nginx/sites-enabled/snipe.conf
    fi
    nginx -t
    systemctl enable --now nginx
    systemctl reload nginx
    ok "Nginx configured. Run 'certbot --nginx -d ${DOMAIN}' to enable HTTPS."
  fi
fi

# Start / restart SNIPE service
systemctl daemon-reload
systemctl enable --now snipe

info "Waiting for health check..."
HEALTH=""
for _ in $(seq 1 15); do
  HEALTH="$(curl -fsS "http://127.0.0.1:${PORT}/api/health" 2>/dev/null || true)"
  if [[ -n "$HEALTH" ]]; then
    break
  fi
  sleep 1
done

if [[ -n "$HEALTH" ]]; then
  ok "Server is healthy: ${HEALTH}"
else
  warn "Health check did not respond yet. Check logs: journalctl -u snipe -n 50"
fi

# Extract initial admin invite code if freshly initialized
INVITE_CODE="$(journalctl -u snipe --no-pager -n 200 2>/dev/null | grep -oE 'INITIAL ADMIN INVITE CODE: [A-Z0-9-]+' | tail -n 1 | awk '{print $NF}' || true)"

echo
printf "${BOLD}========================================${RESET}\n"
printf "${GREEN}${BOLD}   SNIPE is up and running!${RESET}\n"
printf "${BOLD}========================================${RESET}\n"
if [[ -n "$DOMAIN" ]]; then
  if [[ "$PROXY" == "caddy" ]]; then
    printf "  URL         : https://%s\n" "$DOMAIN"
  else
    printf "  URL         : http://%s\n" "$DOMAIN"
  fi
else
  SERVER_IP="$(curl -fsS --max-time 3 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
  printf "  URL         : http://%s:%s\n" "$SERVER_IP" "$PORT"
fi
if [[ -n "$INVITE_CODE" ]]; then
  printf "  ${BOLD}Admin Invite: %s${RESET}\n" "$INVITE_CODE"
fi
printf "\n${DIM}Commands:${RESET}\n"
printf "  Logs    : journalctl -u snipe -f\n"
printf "  Restart : systemctl restart snipe\n"
printf "  Status  : systemctl status snipe\n"
printf "  Update  : re-run this script and choose option 1\n\n"
