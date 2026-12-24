<!-- en -->
## SNIPE v1.1.1

### Bug Fixes
- **Reliable Auto-Updater (Installer & Portable)** — Installed builds now download and run the NSIS installer cleanly with `/UPDATE /P /R` instead of replacing `snipe.exe` directly; portable builds now wait for the exiting process PID and retry file replacement so an update never silently falls back to the old version.
- **Single-Instance Guard** — Launching SNIPE while it is already running in the tray now restores and focuses the existing window instead of opening a duplicate instance.
- **Autostart Path Sync** — Automatically updates the Windows autostart registry entry to the active executable path after upgrading or moving from portable to installer.
- **Clean Self-Host Shutdown on Update** — Stops any running built-in local host before applying updates and removes leftover `snipe.exe.new` files on startup.

### Highlights (from v1.1.0)
- **Built-in Windows Self-Host** — Start your own private SNIPE server in one click right inside `snipe.exe` (works over LAN, Radmin VPN, and Tailscale, and serves the web UI over numeric IP too).
- **Server Profiles** — Switch between different friends' servers in one click without signing out.
- **No More Focus Stealing** — Incoming overlays never interrupt typing, mouse clicks, or fullscreen-borderless games.
- **Live Overlay Controls** — Volume, opacity, scale, and screen corner now apply immediately while a meme is playing.
- **Queue Limit** — Set how many memes can wait in the queue (or turn queuing off).
- **EarTrumpet & Volume Mixer Icon** — SNIPE now shows its own name and icon in Windows audio controls.
- **Accurate Online Status** — Friends appear online only when their desktop app is actually open.
- **GIF Tab & Animated Favorites** — Dedicated GIF category, Favorites moved up front with a star icon and spring animation.
- **Admin User Management** — Admins can grant/remove admin rights, sign out sessions, or remove accounts (`Settings → Users`). First account on a fresh server becomes Admin automatically.
- **Update Alerts & Cleaner Settings** — New-version button right in the title bar, formatted release notes, bilingual **What's New** window, and neatly grouped Settings categories.
<!-- /en -->

<!-- ru -->
## SNIPE v1.1.1

### Исправления
- **Надёжное автообновление (установщик и portable)** — установленная версия теперь скачивает и тихо запускает NSIS-установщик с `/UPDATE /P /R` вместо перезаписи `snipe.exe`; portable ждёт реального завершения процесса по PID и повторяет замену файла, чтобы никогда не запускалась старая версия.
- **Защита от повторного запуска** — если SNIPE уже работает в трее, повторный запуск просто разворачивает существующее окно вместо создания второй копии.
- **Автосинхронизация пути автозапуска** — при старте запись автозапуска Windows автоматически обновляется на текущий путь к `snipe.exe`.
- **Корректная остановка локального хоста при обновлении** — встроенный сервер останавливается перед установкой обновления, а оставшийся `snipe.exe.new` подчищается при запуске.

### Главное в обновлении (из v1.1.0)
- **Свой хост прямо на Windows** — запускайте личный сервер SNIPE одной кнопкой внутри `snipe.exe` (работает по локалке, Radmin VPN и Tailscale, плюс открывается по цифровому IP в браузере).
- **Профили серверов** — переключайтесь между разными серверами друзей в один клик без выхода из аккаунта.
- **Оверлей больше не сбивает ввод** — появление мема не перехватывает фокус, нажатия клавиш и работу мыши в играх и программах.
- **Живая настройка оверлея** — громкость, прозрачность, масштаб и позиция меняются в реальном времени прямо во время показа мема.
- **Лимит очереди** — можно задать максимальное количество мемов в очереди или отключить очередь полностью.
- **Иконка SNIPE в EarTrumpet и микшере Windows** — вместо дефолтной иконки теперь отображается логотип и название SNIPE.
- **Точный статус «В сети»** — друг считается онлайн только при открытом десктоп-приложении, а не вкладке браузера.
- **Вкладка GIF и анимация избранного** — отдельная категория для гифок, «Избранное» вынесено ближе со звёздочкой и плавной анимацией.
- **Управление пользователями для админов** — выдача/снятие админки, сброс сессий и удаление аккаунтов (**Настройки → Юзеры**). Первый зарегистрированный аккаунт на сервере автоматически становится админом.
- **Уведомления об обновлениях и порядок в настройках** — плашка новой версии прямо в титул-баре, форматированный список изменений, окно **«Что нового»** (RU/EN) и логичные разделы настроек.
<!-- /ru -->
