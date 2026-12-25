<div align="center">
  <img src="web/public/icon.svg" alt="SNIPE logo" width="84" height="84" />
  <h1>SNIPE</h1>
  <p><strong>Send memes, clips, and sounds straight onto your friends' screens — right over games and apps.</strong></p>
  <p>Minimalist. Self-hosted (VPS or built-in Windows host). Invite-only. Built with Rust, Tauri v2, and React.</p>

  <p>
    <a href="https://github.com/thedreamty/snipe/releases/latest">
      <img src="https://img.shields.io/github/v/release/thedreamty/snipe?style=for-the-badge&color=6366F1&labelColor=0F172A&logo=github&logoColor=white&label=release" alt="Latest Release" />
    </a>
    <a href="LICENSE">
      <img src="https://img.shields.io/badge/license-MIT-22C55E?style=for-the-badge&labelColor=0F172A&logo=opensourceinitiative&logoColor=white" alt="License: MIT" />
    </a>
    <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20Android-0078D6?style=for-the-badge&labelColor=0F172A&logo=windows11&logoColor=white" alt="Platform: Windows | Linux | Android" />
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

**SNIPE** — лёгкое минималистичное приложение для компании друзей. Поднимаете свой сервер (на VPS или прямо **одной кнопкой внутри `snipe.exe` на Windows**), загружаете в общую базу картинки, GIF, видео со звуком или аудио — и в реальном времени отправляете их прямо на экран друга поверх игр и любых программ.

Никаких алгоритмов, подписок и чужих серверов — всё хранится только у вас.

### Основные возможности

- **Свой сервер где угодно** — встроенный хост прямо в `snipe.exe` на Windows (LAN, Radmin VPN, Tailscale) или обычный Linux VPS.
- **Оверлей поверх игр** — не перехватывает фокус и клики, позволяет выбрать монитор, 7 позиций или случайное место на экране, масштаб, прозрачность, громкость и лимит очереди.
- **Свой плеер в предпросмотре** — полный просмотр по клику с перемоткой, повтором, громкостью, полным экраном и эквалайзером для аудио.
- **Отключение по устройствам** — выключайте мемы только на текущем устройстве, на выбранных или сразу на всех с таймером (15 мин, 1 ч, 3 ч) из шапки и трея, плюс авто-пауза для выбранных игр и программ.
- **Удобная библиотека** — сортировка, фильтрация по `#тегам`, кнопка случайного мема, избранное, коллекции с умными обложками и редактированием.
- **Загрузка и импорт** — drag-and-drop, `Ctrl+V`, обрезка видео, выравнивание громкости (`ffmpeg`) и импорт Shorts/TikTok/Reels (`yt-dlp`).
- **Профили, сквады и админка** — быстрое переключение серверов, смена ника и пароля, сквады по приглашениям, приватность по друзьям, управление юзерами, инвайтами и общим лимитом диска.
- **Android, Linux и автообновления** — нативное приложение для Android с фоновым оверлеем, AppImage/DEB для Linux, веб-версия и встроенные обновления с GitHub.

### Установка (Windows, Linux и Android)

**Windows** — скачайте релиз на **[GitHub Releases](https://github.com/thedreamty/snipe/releases/latest)**:

- **Установщик (`SNIPE_1.3.0_x64-setup.exe`)** — обычная установка с ярлыком в меню «Пуск» и чистым удалением.
- **Portable (`snipe.exe`)** — один автономный файл без установки (внутри уже встроен локальный сервер). Поддерживает автообновление прямо из **Настройки → Приложение → Обновления**.

**Linux (x86_64)** — установка одной командой без `sudo` (автоматически ставит AppImage, ярлык, иконку и обновляется прямо внутри приложения):

```bash
curl -fsSL https://raw.githubusercontent.com/thedreamty/snipe/main/scripts/install-client.sh | bash
```

Также на странице релизов доступны `.AppImage` и `.deb` (для Debian/Ubuntu). Удаление без потери настроек: добавьте `-s -- --uninstall`.

**Android (arm64)** — скачайте **`SNIPE_1.3.0_android-arm64.apk`** со страницы **[GitHub Releases](https://github.com/thedreamty/snipe/releases/latest)**:

- Мобильный интерфейс, фоновая служба оверлея поверх других приложений (работает даже если SNIPE закрыт), вертикальный редактор позиций, случайная позиция и встроенные обновления APK.
- При первом открытии зайдите в **Настройки → Оверлей** и выдайте разрешения (показ поверх приложений, уведомления службы и без ограничений батареи).

При первом запуске можно либо ввести адрес существующего сервера (например, `https://snipe.example.com` или `http://26.x.x.x:8090`), либо нажать **«Свой хост на этом ПК»** и запустить собственный сервер в один клик.

### Горячие клавиши (по умолчанию)

Все бинды глобальные (работают в играх) и переназначаются в **Настройки → Оверлей → Бинды**:

- `Ctrl + Alt + X` — пропустить / закрыть текущий мем
- `Ctrl + Alt + Backspace` — остановить всё и очистить очередь
- `Ctrl + Alt + D` — включить / выключить приём мемов
- `Ctrl + Alt + S` — показать / скрыть главное окно
- `Ctrl + V` *(в приложении)* — вставить медиа из буфера для загрузки
- `Ctrl + R` / `F5` *(в приложении)* — плавное обновление списка мемов

### Свой сервер на VPS

Установка одной командой (интерактивный скрипт спросит домен, прокси, порт и лимиты):

```bash
curl -fsSL https://raw.githubusercontent.com/thedreamty/snipe/main/scripts/install-server.sh | sudo bash
```

Пошаговая ручная инструкция: **[docs/SERVER_SETUP.md](docs/SERVER_SETUP.md)**

</details>

---

## What is SNIPE?

**SNIPE** is a lightweight, private meme-delivery app made for friend groups. Run your own server — either on a small Linux VPS or **directly inside `snipe.exe` on Windows with one click** — upload images, GIFs, video clips, or sounds to your shared vault, and fire them onto a friend's screen in real time as a borderless, non-intrusive overlay right over games and apps.

No algorithms, no public feeds, no subscriptions. Everything stays on your own machine or server.

---

## Features

| Feature | Description |
| :--- | :--- |
| **Built-in Self-Host & VPS** | Run a private server right inside `snipe.exe` on Windows (LAN, Radmin VPN, Tailscale) or host 24/7 on a Linux VPS. |
| **Live Overlay Over Games** | Never steals focus or blocks clicks. Choose target monitor, 7 fixed zones or random screen position, scale, opacity, volume, queue limit, and global hotkeys. |
| **Built-in Preview Player** | Full preview on click with a custom video/audio player (seek, loop, volume, fullscreen, equalizer, and keyboard shortcuts). |
| **Per-Device & Timed Mute** | Mute memes on just this device, selected devices, or all devices at once (15m, 1h, 3h, or until off), plus auto-mute while selected games/apps run. |
| **Sorting, Tags & Collections** | Sort by newest/popular/largest/A–Z, filter by clickable `#tags`, fire random memes, and organize adaptive editable collections. |
| **Upload, Trim & URL Import** | Drag-and-drop or `Ctrl+V` upload with video trimming, optional loudness leveling (`ffmpeg`), and Shorts/TikTok/Reels import (`yt-dlp`). |
| **Profiles, Squads & Admin** | Switch servers in one click, change nickname & password, invite-only squads, per-friend privacy toggles, and admin controls for users, invites, and storage limit. |
| **Android, Linux & Updates** | Native Android APK with background overlays, Linux AppImage/`.deb`, web PWA, and built-in updates from GitHub with live progress. |

---

## Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/settings.png" alt="Overlay Position Editor" />
      <br />
      <sub><strong>Grouped Settings &amp; Overlay Editor</strong> — live position, scale, opacity, volume &amp; queue</sub>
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
      <sub><strong>Sign In, Profiles &amp; Host on This PC</strong> — connect to any server or start your own in one click</sub>
    </td>
  </tr>
</table>

---

## Installation

### Windows Desktop Client

Grab the latest build from **[GitHub Releases](https://github.com/thedreamty/snipe/releases/latest)**:

- **Installer (`SNIPE_1.3.0_x64-setup.exe`)** — standard Windows installer with Start Menu shortcut and clean uninstall.
- **Portable (`snipe.exe`)** — single standalone executable with no installation required and the full SNIPE server embedded inside. Supports one-click in-app self-updates (`Settings → App → Updates`).

> [!NOTE]
> **Windows SmartScreen:** Because release builds are unsigned open-source binaries, Windows may show *"Windows protected your PC"* on first launch. Click **More info → Run anyway** (or build from source below).

#### First Launch

1. Open **SNIPE**.
2. Either enter your server URL (e.g. `https://snipe.example.com` or `http://26.x.x.x:8090`), **or** click **Host on this PC** to start a built-in server right inside the app.
3. On a brand-new server, SNIPE automatically detects empty setup and switches straight to **Invite signup** — the **first registered account automatically becomes Admin** (see [Server Setup Guide](docs/SERVER_SETUP.md#7-first-time-setup--admin-account)).

> [!TIP]
> There is **no default public server** baked into official builds. You control which server you connect to.

---

### Linux Desktop Client (x86_64)

Install with one command (no `sudo` required — sets up the AppImage, launcher shortcut, icon, and in-app self-updates):

```bash
curl -fsSL https://raw.githubusercontent.com/thedreamty/snipe/main/scripts/install-client.sh | bash
```

Prebuilt `.AppImage` and `.deb` (Debian/Ubuntu) packages are also available on **[GitHub Releases](https://github.com/thedreamty/snipe/releases/latest)**. To uninstall while keeping your saved settings:

```bash
curl -fsSL https://raw.githubusercontent.com/thedreamty/snipe/main/scripts/install-client.sh | bash -s -- --uninstall
```

---

### Android App (arm64)

Download **`SNIPE_1.3.0_android-arm64.apk`** from **[GitHub Releases](https://github.com/thedreamty/snipe/releases/latest)**:

- Mobile-first interface with bottom navigation, portrait 7-zone / random position editor, and built-in APK updater.
- Real background overlay service over games and other apps (survives closing SNIPE or rebooting). Open **Settings → Overlay** once to grant overlay, notification, and unrestricted battery permissions.

---

### Web & Mobile (PWA)

No install needed on phones or non-Windows machines — just open your server URL in Chrome, Edge, Safari, or Firefox:

- **Android (Chrome):** Menu → **Install app** / **Add to Home screen** *(requires HTTPS)*. Once installed, SNIPE appears in Android's system **Share** sheet (`Share → SNIPE`) to upload memes straight from your gallery.
- **iOS (Safari):** Share → **Add to Home Screen**.

---

## Hotkeys

All desktop hotkeys are global (work inside games) and fully rebindable in **Settings → Overlay → Hotkeys**:

| Default Combo | Action |
| :--- | :--- |
| `Ctrl + Alt + X` | Skip / close current meme |
| `Ctrl + Alt + Backspace` | Stop all &amp; clear the queue |
| `Ctrl + Alt + D` | Toggle mute memes |
| `Ctrl + Alt + S` | Show / hide main window |
| `Ctrl + V` *(in app)* | Paste image / video / audio from clipboard to upload |
| `Ctrl + R` / `F5` *(in app)* | Smoothly refresh vault &amp; reconnect WebSocket |

---

## Self-Hosting

You have two ways to host SNIPE for your friends:

1. **Right inside `snipe.exe` on Windows (No VPS)** — Click **Host on this PC** on the login screen (or **Settings → App → Self-Host**), press **Start server**, and share your LAN / Radmin VPN / Tailscale URL. Works over numeric IP in both desktop and browser clients.
2. **Linux VPS (24/7 with HTTPS &amp; PWA)** — Run the interactive installer (`curl -fsSL https://raw.githubusercontent.com/thedreamty/snipe/main/scripts/install-server.sh | sudo bash`) or follow the manual guide:
   **[docs/SERVER_SETUP.md](docs/SERVER_SETUP.md)**

---

## Architecture

```text
snipe/
├── server/                   # Rust library + binary (Axum 0.8 + Tokio + SQLx/SQLite WAL + Argon2 + BLAKE3)
├── web/                      # Shared React 19 + TypeScript + Vite + Tailwind v4 frontend (PWA + desktop/mobile UI)
├── desktop/src-tauri/        # Tauri v2 Windows/Linux/Android client (overlay, hotkeys, tray, embedded server, updater)
├── desktop/android-overlay/  # Native Android Kotlin overlay service, bridge, boot receiver, and adaptive icons
├── scripts/                  # Client/server installers and Android overlay patch script
└── docs/
    ├── SERVER_SETUP.md       # Complete self-hosting guide (VPS + Windows PC)
    ├── RELEASE_NOTES.md      # Curated bilingual release notes
    └── screenshots/          # Clean demo screenshots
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

### 2. Build Standalone Server

```bash
cd server
cargo build --release
```

Binary output: `server/target/release/snipe-server` (or `.exe` on Windows).

### 3. Build Windows Portable `snipe.exe` &amp; NSIS Installer

```bash
cd desktop/src-tauri
npx @tauri-apps/cli@2 build --bundles nsis
```

Outputs:
- Portable (with embedded server): `desktop/src-tauri/target/release/snipe.exe`
- Installer: `desktop/src-tauri/target/release/bundle/nsis/SNIPE_1.3.0_x64-setup.exe`

---

## Security

SNIPE is designed to stay safe even on an exposed VPS:

- **Passwords:** Argon2id hashing with per-user salts and dummy verification on unknown usernames to prevent timing enumeration.
- **Sessions:** Cryptographically random 256-bit tokens stored **hashed (`blake3`)** in SQLite with a 30-day expiration, admin session kick, and one-click *Log out all devices*.
- **Media Validation:** Magic-byte sniffing (`infer`) on every upload/import, BLAKE3 deduplication, storage quotas, and `X-Content-Type-Options: nosniff`.
- **SSRF Protection:** URL imports block private/loopback/link-local/CGNAT/IPv6-ULA ranges, validate every redirect hop manually, pin resolved IPs against DNS rebinding, stream-limit response sizes, and run `yt-dlp` with `--no-exec --proto https,http` and hard timeouts.
- **Access Control:** Squad membership checks on delivery, owner/admin checks on edits &amp; deletes, atomic invite-only signup, invite-only squads, and guarded admin user management.
- **Headers &amp; Limits:** Strict `Content-Security-Policy` (server &amp; Tauri), `HSTS`, per-IP global rate limiting, per-username login brute-force protection, WebSocket frame limit (`16 KB`), and max 6 concurrent WS connections per user.
- **Safe Self-Updater:** Host allowlist, redirect validation, streaming size cap, PE `MZ` check, and environment-variable-passed PowerShell replacement (no shell string interpolation).

Found a security issue? Please open a [GitHub Security Advisory](https://github.com/thedreamty/snipe/security/advisories/new) instead of a public issue.

---

## License

MIT — see [LICENSE](LICENSE).
