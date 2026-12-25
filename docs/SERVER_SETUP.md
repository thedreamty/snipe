# Self-Hosting SNIPE Server

This guide walks you through deploying your own private **SNIPE** server on a Linux VPS (Debian / Ubuntu) with HTTPS, WebSocket support, video thumbnails, URL import, and a hardened `systemd` service.

---

## Quick Install (Interactive Script)

On a fresh Debian/Ubuntu/Fedora/Arch VPS, you can run the interactive installer instead of following the manual steps below. It asks for your domain (optional), reverse proxy (Caddy/Nginx/none), port, upload/storage limits, installs dependencies (`ffmpeg`, `yt-dlp`, Rust, Node.js, `pnpm`), builds SNIPE, sets up a hardened `systemd` service, and prints your initial admin invite code:

```bash
curl -fsSL https://raw.githubusercontent.com/thedreamty/snipe/main/scripts/install-server.sh | sudo bash
```

Re-running the same command on an existing installation lets you quickly update or reconfigure it.

---

## Requirements

- Linux VPS (1 vCPU, 1 GB RAM, 20 GB+ disk is plenty for a friend group; enable swap if building Rust on 1 GB RAM)
- A domain or subdomain pointing to your server IP (e.g. `snipe.example.com`)
- Rust toolchain (`rustup` / `cargo`)
- Node.js 20+ and `pnpm` (to build the web/PWA frontend)
- Reverse proxy: **Caddy** (recommended, automatic TLS) or **Nginx**
- Optional: `ffmpeg` (video thumbnails & trimmer) and `yt-dlp` (import Shorts/TikTok/Reels by URL)

---

## 1. Install Dependencies

```bash
# System packages
sudo apt update
sudo apt install -y build-essential pkg-config libssl-dev sqlite3 curl git ffmpeg

# Optional: yt-dlp for importing videos by URL
sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
sudo chmod a+rx /usr/local/bin/yt-dlp

# Rust toolchain
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source "$HOME/.cargo/env"

# Node.js + pnpm (skip if you build web/dist locally and upload it)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pnpm
```

---

## 2. Clone & Build

```bash
git clone https://github.com/thedreamty/snipe.git /opt/snipe/src
cd /opt/snipe/src

# Build the shared web/PWA frontend
cd web
pnpm install
pnpm build

# Build the Rust backend server
cd ../server
# On low-RAM VPS instances (1–2 GB), set CARGO_BUILD_JOBS=1 to avoid OOM
CARGO_BUILD_JOBS=1 cargo build --release
```

---

## 3. Directory Layout & Dedicated User

```bash
sudo useradd --system --home-dir /opt/snipe --shell /usr/sbin/nologin snipe || true
sudo mkdir -p /opt/snipe/data /opt/snipe/web
sudo cp /opt/snipe/src/server/target/release/snipe-server /opt/snipe/snipe-server
sudo chmod 755 /opt/snipe/snipe-server
sudo cp -r /opt/snipe/src/web/dist/* /opt/snipe/web/
sudo chown -R snipe:snipe /opt/snipe/data /opt/snipe/web
```

---

## 4. Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `SNIPE_ADDR` | `0.0.0.0:8080` | Listen address. Use `127.0.0.1:8090` behind a reverse proxy. |
| `SNIPE_DATA_DIR` | `./data` | Directory for `snipe.db` and deduplicated media files. |
| `SNIPE_STATIC_DIR` | `../web/dist` | Path to built frontend assets. Set to `/opt/snipe/web`. |
| `SNIPE_MAX_UPLOAD_MB` | `25` | Maximum upload file size in megabytes. |
| `SNIPE_MAX_TOTAL_STORAGE_MB` | `4096` | Total vault storage quota in megabytes. |
| `SNIPE_ALLOWED_ORIGINS` | *(any)* | Comma-separated allowed CORS origins. **Set this in production** (include your domain and Tauri desktop origins). |
| `RUST_LOG` | `snipe_server=info,tower_http=info` | Logging verbosity filter. |

---

## 5. Hardened `systemd` Service

Create `/etc/systemd/system/snipe.service`:

```ini
[Unit]
Description=SNIPE Meme Delivery Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=snipe
Group=snipe
WorkingDirectory=/opt/snipe
ExecStart=/opt/snipe/snipe-server
Restart=on-failure
RestartSec=3

Environment=SNIPE_ADDR=127.0.0.1:8090
Environment=SNIPE_DATA_DIR=/opt/snipe/data
Environment=SNIPE_STATIC_DIR=/opt/snipe/web
Environment=SNIPE_MAX_UPLOAD_MB=25
Environment=SNIPE_MAX_TOTAL_STORAGE_MB=4096
Environment=SNIPE_ALLOWED_ORIGINS=https://snipe.example.com,http://tauri.localhost,https://tauri.localhost,tauri://localhost
Environment=RUST_LOG=snipe_server=info,tower_http=info

# Sandboxing & hardening
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/snipe/data
CapabilityBoundingSet=

[Install]
WantedBy=multi-user.target
```

Enable and start the service:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now snipe
sudo systemctl status snipe
```

---

## 6. Reverse Proxy (HTTPS + WebSockets)

### Option A: Caddy (Recommended)

Caddy automatically obtains and renews TLS certificates and handles WebSocket upgrades out of the box.

`/etc/caddy/Caddyfile`:

```caddyfile
snipe.example.com {
    request_body {
        max_size 30MB
    }
    reverse_proxy 127.0.0.1:8090
}
```

Reload Caddy:

```bash
sudo systemctl reload caddy
```

### Option B: Nginx

`/etc/nginx/sites-available/snipe.conf`:

```nginx
server {
    listen 80;
    server_name snipe.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name snipe.example.com;

    ssl_certificate     /etc/letsencrypt/live/snipe.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/snipe.example.com/privkey.pem;

    client_max_body_size 30M;

    location / {
        proxy_pass http://127.0.0.1:8090;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # WebSocket support
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
```

> **Note:** SNIPE only trusts `X-Real-IP` / `X-Forwarded-For` headers when the TCP peer is loopback (`127.0.0.1` / `::1`), so always keep `SNIPE_ADDR=127.0.0.1:8090` behind your local proxy.

Enable and reload Nginx:

```bash
sudo ln -s /etc/nginx/sites-available/snipe.conf /etc/nginx/sites-enabled/snipe.conf
sudo nginx -t && sudo systemctl reload nginx
```

---

## 7. First-Time Setup & Admin Account

On the very first startup (when the database has no users), SNIPE prints a one-time bootstrap invite code to the journal:

```bash
sudo journalctl -u snipe -n 50 --no-pager | grep "INITIAL ADMIN INVITE"
```

Example output:

```text
INITIAL ADMIN INVITE CODE: SNIPE-A1B2C3
```

1. Open your **SNIPE** desktop client or visit `https://snipe.example.com` in your browser.
2. When the server has zero users yet, SNIPE automatically detects this via `GET /api/auth/setup-status`, switches straight to **Invite signup**, and shows an **Initial server setup** banner.
3. Enter your server URL (`https://snipe.example.com`), pick a username and strong password (8+ chars), and paste the bootstrap invite code.
4. **The very first registered account automatically becomes Server Admin.**

> **Why the bootstrap invite code?** Even on a fresh domain exposed to the internet, nobody else can claim Admin privileges without reading the one-time code from your server logs.

### What Admins Can Do

- **Settings → Users:** View all accounts, grant or revoke **Admin** privileges for other friends (the last remaining admin cannot be demoted), force sign-out active sessions, or remove accounts (shared vault memes & squads are preserved under the deleting admin).
- **Settings → Invites:** Generate one-time invite codes, copy shareable `https://snipe.example.com/?invite=SNIPE-XXXXXX` links, and revoke unused codes.
- **Vault:** Edit or delete any meme on the server (regular users can only manage their own uploads).

---

## 8. Updating the Server

```bash
cd /opt/snipe/src
git pull

# Rebuild frontend
cd web
pnpm install
pnpm build
sudo rm -rf /opt/snipe/web/*
sudo cp -r dist/* /opt/snipe/web/
sudo chown -R snipe:snipe /opt/snipe/web

# Rebuild backend & restart
cd ../server
CARGO_BUILD_JOBS=1 cargo build --release
sudo systemctl stop snipe
sudo cp target/release/snipe-server /opt/snipe/snipe-server
sudo chmod 755 /opt/snipe/snipe-server
sudo systemctl start snipe
```

Verify health:

```bash
curl -sS https://snipe.example.com/api/health
# Expected: {"status":"ok","version":"1.2.0"}
```

> **Tip:** Starting with `v1.2.0`, admins can also adjust the total vault storage limit live from **Settings → Admin → Storage** without restarting the server.

---

## 9. Backups

Everything persistent lives inside `/opt/snipe/data`:

```bash
# Safe hot backup of SQLite WAL database + media archive
sudo sqlite3 /opt/snipe/data/snipe.db ".backup '/tmp/snipe-db-backup.db'"
sudo tar -czf "/root/snipe-backup-$(date +%F).tar.gz" -C /tmp snipe-db-backup.db -C /opt/snipe/data media
sudo rm -f /tmp/snipe-db-backup.db
```

---

## 10. Security Checklist

- [ ] `SNIPE_ADDR` bound to `127.0.0.1` (not exposed directly without HTTPS).
- [ ] `SNIPE_ALLOWED_ORIGINS` explicitly lists your domain and Tauri origins (`http://tauri.localhost,https://tauri.localhost,tauri://localhost`).
- [ ] `systemd` sandboxing enabled (`NoNewPrivileges`, `ProtectSystem=strict`, `ReadWritePaths=/opt/snipe/data`, `CapabilityBoundingSet=`).
- [ ] `SNIPE_MAX_TOTAL_STORAGE_MB` configured appropriately for your VPS disk.
- [ ] Regular backups of `/opt/snipe/data` scheduled.
- [ ] `yt-dlp` updated periodically (`sudo yt-dlp -U`) if URL imports are enabled.

---

## 11. Hosting Directly From Windows (No VPS)

For a small friend group, you can run a SNIPE server right inside the Windows desktop app (`snipe.exe`):

1. Open **SNIPE** → click **Host on this PC** on the login screen (or **Settings → App → Self-Host**).
2. Leave port `8090` (or pick any port `1024–65535`) and click **Start server**.
3. Share your **LAN**, **Radmin VPN**, or **Tailscale** URL (`http://<ip>:8090`) with friends — both desktop clients and browsers work directly over numeric IP.
4. Click **Connect to my server** to claim the initial Admin account using the displayed bootstrap invite code.

> **Notes for numeric-IP HTTP hosting:**
> - Allow the chosen port in Windows Firewall if friends cannot connect.
> - Because plain `http://` is unencrypted, prefer a private VPN mesh (**Tailscale / Radmin VPN / ZeroTier**) rather than exposing port `8090` directly to the public internet.
> - Mobile PWA installation / Android Share Target requires `https://` with a domain name.

