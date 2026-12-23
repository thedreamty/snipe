<div align="center">
  <img src="web/public/icon.svg" alt="SNIPE logo" width="84" height="84" />
  <h1>SNIPE</h1>
  <p><strong>Send memes, clips, and sounds straight onto your friends' screens — right over games and apps.</strong></p>
  <p>Minimalist. Self-hosted. Invite-only. Built with Rust, Tauri v2, and React.</p>

  <p>
    <a href="https://github.com/thedreamty/snipe/releases/latest">
      <img src="https://img.shields.io/github/v/release/thedreamty/snipe?style=for-the-badge&color=6366F1&labelColor=0F172A&logo=github&logoColor=white&label=release" alt="Latest Release" />
    </a>
    <a href="LICENSE">
      <img src="https://img.shields.io/badge/license-MIT-22C55E?style=for-the-badge&labelColor=0F172A&logo=opensourceinitiative&logoColor=white" alt="License: MIT" />
    </a>
    <img src="https://img.shields.io/badge/platform-Windows%20%7C%20PWA-0078D6?style=for-the-badge&labelColor=0F172A&logo=windows11&logoColor=white" alt="Platform: Windows | PWA" />
    <img src="https://img.shields.io/badge/backend-Rust%20%2B%20Axum-EA580C?style=for-the-badge&labelColor=0F172A&logo=rust&logoColor=white" alt="Rust + Axum" />
    <img src="https://img.shields.io/badge/desktop-Tauri%20v2-06B6D4?style=for-the-badge&labelColor=0F172A&logo=tauri&logoColor=white" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/frontend-React%2019-0EA5E9?style=for-the-badge&labelColor=0F172A&logo=react&logoColor=white" alt="React 19" />
    <img src="https://img.shields.io/badge/self--hosted-yes-A855F7?style=for-the-badge&labelColor=0F172A&logo=serverfault&logoColor=white" alt="Self-hosted" />
  </p>

  <p>
    <a href="#installation">Download</a> ·
    <a href="#screenshots">Screenshots</a> ·
    <a href="docs/SERVER_SETUP.md">Server Setup Guide</a> ·
    <a href="#hotkeys">Hotkeys</a> ·
    <a href="#building-from-source">Build from Source</a>
  </p>
</div>

<br />

<p align="center">
  <img src="docs/screenshots/vault.png" alt="SNIPE Vault Screenshot" width="100%" />
</p>

<details>
<summary><strong>Читать описание на русском (RU)</strong></summary>

<br />

**SNIPE** — лёгкое минималистичное приложение для компании друзей. Поднимаете один свой сервер, загружаете в общую базу картинки, GIF, видео со звуком или аудио — и в реальном времени отправляете их прямо на экран друга поверх игр и любых программ.

Никаких алгоритмов, подписок и чужих серверов — всё хранится только у вас.

### Основные возможности

- **Прозрачный живой оверлей** — фото, GIF, MP4/WebM с звуком и MP3/OGG с тонкой полоской прогресса, очередью (`+N`) и локальным кешированием.
- **Визуальный редактор оверлея** — выбор угла или центра на макете 16:9, масштаб (`50–150%`), прозрачность, максимальная громкость, длительность фото и кулдаун.
- **Авто-DND (исключения процессов)** — оверлей автоматически молчит, пока запущены выбранные игры или программы (можно выбрать из открытых окон или вписать `.exe` вручную).
- **Умная очередь и «Не беспокоить»** — мемы не накладываются друг на друга; DND включается в интерфейсе, по горячей клавише или из трея.
- **Обрезка видео и импорт по ссылке** — drag-and-drop и вставка из буфера (`Ctrl+V`), встроенный триммер (`ffmpeg`), а также импорт по прямой ссылке или из Shorts/TikTok/Reels (`yt-dlp`).
- **Сквады и коллекции** — приглашения в сквады для отправки группе друзей, публичные и приватные подборки мемов.
- **Контроль приватности** — регистрация строго по инвайтам, переключатели приёма мемов от каждого друга и выход со всех устройств одной кнопкой.
- **Статистика** — *Top Snipers*, *Most Sniped* и самые популярные мемы сервера.
- **Веб и Android PWA** — открывается в любом браузере; на Android поддерживается системное **Поделиться → SNIPE**.
- **Автообновление и языки** — обновление portable-версии с GitHub в один клик, автоопределение / русский / английский интерфейс и меню трея.

### Установка (Windows)

Скачайте актуальный релиз на странице **[GitHub Releases](https://github.com/thedreamty/snipe/releases/latest)**:

- **Установщик (`SNIPE_x.x.x_x64-setup.exe`)** — обычная установка с ярлыком в меню «Пуск» и чистым удалением.
- **Portable (`snipe.exe`)** — один автономный файл без установки. Поддерживает автообновление прямо из **Настройки → Обновления**.

При первом запуске введите адрес вашего сервера (или сервера друга), перейдите на **По инвайту**, укажите инвайт-код, логин и пароль (от 8 символов). В официальных сборках **нет зашитого публичного сервера**.

### Веб-версия и телефон (PWA)

Откройте адрес вашего сервера в браузере и нажмите **Установить приложение / На главный экран** — на Android появится быстрая отправка файлов через **Поделиться → SNIPE**.

### Горячие клавиши (по умолчанию)

Все бинды глобальные (работают в играх) и переназначаются в **Настройки → Бинды**:

- `Ctrl + Alt + X` — пропустить / закрыть текущий мем
- `Ctrl + Alt + Backspace` — остановить всё и очистить очередь
- `Ctrl + Alt + D` — включить / выключить «Не беспокоить»
- `Ctrl + Alt + S` — показать / скрыть главное окно
- `Ctrl + V` *(в приложении)* — вставить медиа из буфера для загрузки
- `Ctrl + R` / `F5` *(в приложении)* — плавное обновление списка мемов

### Свой сервер

Подробная пошаговая инструкция (зависимости, защищённый `systemd`, **Caddy** и **Nginx**, `ffmpeg` / `yt-dlp`, бэкапы и обновление):
**[docs/SERVER_SETUP.md](docs/SERVER_SETUP.md)**

</details>

---

## What is SNIPE?

**SNIPE** is a lightweight, private meme-delivery app made for friend groups. Run one small server for your crew, upload images, GIFs, video clips, or sounds to your shared vault, and fire them onto a friend's screen in real time — as a borderless, click-through overlay that floats right on top of fullscreen-borderless games and apps.

No algorithms, no public feeds, no subscriptions. Everything stays on your own server.

---

## Features

| Feature | Description |
| :--- | :--- |
| **Transparent Live Overlay** | Images, GIFs, MP4/WebM videos with sound, and MP3/OGG audio play smoothly with a whisper-thin progress line, queue counter (`+N`), and local Cache API playback. |
| **Visual Overlay Editor** | Pick any screen corner (or center) on a live 16:9 preview, adjust scale (`50–150%`), opacity, max volume, image duration, and cooldown. |
| **Auto-DND Exclusions** | Automatically silence overlays while chosen games or apps are running (pick directly from currently open windows or add `.exe` names manually). |
| **Smart Queue & DND** | No more overlapping chaos — incoming memes queue cleanly. Flip **Do Not Disturb** from the app, hotkey, or system tray. |
| **Video Trimmer & URL Import** | Drag-and-drop or `Ctrl+V` upload with built-in dual-handle video trimming (`ffmpeg`), plus direct link / Shorts / TikTok / Reels import (`yt-dlp`). |
| **Squads & Collections** | Invite-only squads (`Weekend Squad`) for group targeting, plus public or private meme collections. |
| **Privacy Controls** | Per-friend receive toggles (enable/disable everyone in one click), invite-only accounts, and one-click "Sign out all devices". |
| **Stats & Leaderboards** | Track *Top Snipers*, *Most Sniped*, and *Most Fired Memes* across your server. |
| **Web / Mobile PWA** | Open your server URL in any browser to browse, upload, and snipe on the go — includes Android **Share → SNIPE** support. |
| **Built-in Updater & i18n** | One-click portable updates directly from GitHub Releases, plus **Auto / English / Russian** UI & tray localization. |

---

## Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/settings.png" alt="Overlay Position Editor" />
      <br />
      <sub><strong>Visual Overlay Editor</strong> — position picker, scale, opacity &amp; volume</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/stats.png" alt="Stats and Leaderboards" />
      <br />
      <sub><strong>Stats &amp; Leaderboards</strong> — top snipers, targets &amp; vault usage</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/auth.png" alt="Sign In and Invite Signup" width="75%" />
      <br />
      <sub><strong>Clean Sign-In &amp; Invite Signup</strong> — connect to any self-hosted SNIPE server</sub>
    </td>
  </tr>
</table>

---

## Installation

### Windows Desktop Client

Grab the latest build from **[GitHub Releases](https://github.com/thedreamty/snipe/releases/latest)**:

- **Installer (`SNIPE_x.x.x_x64-setup.exe`)** — standard Windows installer with Start Menu shortcut and clean uninstall.
- **Portable (`snipe.exe`)** — single standalone executable, no installation required. Drop it anywhere and run it. Supports one-click in-app self-updates (`Settings → Updates`).

> [!NOTE]
> **Windows SmartScreen:** Because release builds are unsigned open-source binaries, Windows may show *"Windows protected your PC"* on first launch. Click **More info → Run anyway** (or build from source below).

#### First Launch

1. Open **SNIPE**.
2. Enter your server URL (e.g. `https://snipe.example.com`) — either your own self-hosted server or one your friend runs.
3. Switch to **Invite signup**, enter your invite code, pick a username and password (8+ characters), and you're in.

> [!TIP]
> There is **no default public server** baked into official builds. You control which server you connect to.

---

### Web & Mobile (PWA)

No install needed on phones or non-Windows machines — just open your server URL in Chrome, Edge, Safari, or Firefox:

- **Android (Chrome):** Menu → **Install app** / **Add to Home screen**. Once installed, SNIPE appears in Android's system **Share** sheet (`Share → SNIPE`) to upload memes straight from your gallery.
- **iOS (Safari):** Share → **Add to Home Screen**.

---

## Hotkeys

All desktop hotkeys are global (work inside games) and fully rebindable in **Settings → Hotkeys**:

| Default Combo | Action |
| :--- | :--- |
| `Ctrl + Alt + X` | Skip / close current meme |
| `Ctrl + Alt + Backspace` | Stop all &amp; clear the queue |
| `Ctrl + Alt + D` | Toggle Do Not Disturb (DND) |
| `Ctrl + Alt + S` | Show / hide main window |
| `Ctrl + V` *(in app)* | Paste image / video / audio from clipboard to upload |
| `Ctrl + R` / `F5` *(in app)* | Smoothly refresh vault &amp; reconnect WebSocket |

---

## Self-Hosting Your Own Server

Hosting SNIPE for your friends takes about 10 minutes on any small Linux VPS (1 vCPU / 1 GB RAM is plenty):

- Full copy-paste guide (dependencies, hardened `systemd` unit, **Caddy** &amp; **Nginx** configs, `ffmpeg` / `yt-dlp`, backups, updates):
  **[docs/SERVER_SETUP.md](docs/SERVER_SETUP.md)**

Quick local test:

```bash
cd server
cargo run
```

On first run (with an empty database), the server prints your one-time admin invite code:

```text
INITIAL ADMIN INVITE CODE: SNIPE-XXXXXX
```

---

## Architecture

```text
snipe/
├── server/              # Rust backend (Axum 0.8 + Tokio + SQLx/SQLite WAL + Argon2 + BLAKE3)
├── web/                 # Shared React 19 + TypeScript + Vite + Tailwind v4 frontend (PWA + desktop UI)
├── desktop/src-tauri/   # Tauri v2 Windows client (overlay queue, tray menu, hotkeys, updater, Auto-DND)
└── docs/
    ├── SERVER_SETUP.md  # Complete self-hosting guide
    └── screenshots/     # Clean demo screenshots
```

---

## Building from Source

### Prerequisites

- [Rust](https://rustup.rs/) (stable)
- [Node.js](https://nodejs.org/) 20+ &amp; [pnpm](https://pnpm.io/)
- Windows WebView2 runtime (preinstalled on Windows 10/11) for building the desktop client

### 1. Build Web Frontend

```bash
cd web
pnpm install
pnpm build
```

*(Optional: set `VITE_DEFAULT_SERVER_URL=https://snipe.example.com` before `pnpm build` if you want a custom private build pre-filled with your server URL.)*

### 2. Build Server

```bash
cd server
cargo build --release
```

Binary output: `server/target/release/snipe-server` (or `.exe` on Windows).

### 3. Build Windows Portable `snipe.exe`

```bash
cd desktop/src-tauri
cargo build --release --features tauri/custom-protocol
```

Binary output: `desktop/src-tauri/target/release/snipe.exe`.

---

## Security

SNIPE is designed to stay safe even on an exposed VPS:

- **Passwords:** Argon2id hashing with per-user salts and dummy verification on unknown usernames to prevent timing enumeration.
- **Sessions:** Cryptographically random 256-bit tokens stored **hashed (`blake3`)** in SQLite with a 30-day expiration and one-click *Log out all devices*.
- **Media Validation:** Magic-byte sniffing (`infer`) on every upload/import, BLAKE3 deduplication, storage quotas, and `X-Content-Type-Options: nosniff`.
- **SSRF Protection:** URL imports block private/loopback/link-local/CGNAT/IPv6-ULA ranges, validate every redirect hop manually, pin resolved IPs against DNS rebinding, stream-limit response sizes, and run `yt-dlp` with `--no-exec --proto https,http` and hard timeouts.
- **Access Control:** Squad membership checks on delivery, owner/admin checks on edits &amp; deletes, invite-only signup, and invite-only squads.
- **Headers &amp; Limits:** Strict `Content-Security-Policy` (server &amp; Tauri), `HSTS`, per-IP global rate limiting, per-username login brute-force protection, WebSocket frame limit (`16 KB`), and max 6 concurrent WS connections per user.
- **Safe Self-Updater:** Host allowlist, redirect validation, streaming size cap, PE `MZ` check, and environment-variable-passed PowerShell replacement (no shell string interpolation).

Found a security issue? Please open a [GitHub Security Advisory](https://github.com/thedreamty/snipe/security/advisories/new) instead of a public issue.

---

## License

MIT — see [LICENSE](LICENSE).
