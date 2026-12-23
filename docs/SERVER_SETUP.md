# Self-Hosting SNIPE Server

This guide walks you through deploying your own private **SNIPE** server on a Linux VPS (Debian / Ubuntu) with HTTPS, WebSocket support, video thumbnails, URL import, and a hardened `systemd` service.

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

## 7. First Run & Inviting Friends

On the very first startup (when the database has no users), SNIPE prints a one-time admin bootstrap invite code to the journal:

```bash
sudo journalctl -u snipe -n 50 --no-pager | grep "INITIAL ADMIN INVITE"
```

Example output:

```text
INITIAL ADMIN INVITE CODE: SNIPE-A1B2C3
```

1. Open your **SNIPE** desktop client or visit `https://snipe.example.com` in your browser.
2. Switch to **Invite signup**, enter your server URL (`https://snipe.example.com`), pick a username and strong password (8+ chars), and paste the bootstrap invite code.
3. The very first registered account automatically becomes **Admin**.
4. Open **Settings → Invites** to generate one-time invite codes or shareable `https://snipe.example.com/?invite=SNIPE-XXXXXX` links for your friends.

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
# Expected: {"status":"ok","version":"1.0.0"}
```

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
