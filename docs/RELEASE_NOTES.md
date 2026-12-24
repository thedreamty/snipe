<!-- en -->
## SNIPE v1.2.0

### What's New
- **Meme Preview Modal & Custom Player** — Click any meme card or title to open a full uncropped preview with a custom monochrome video/audio player (play/pause, seek, loop, volume/mute, fullscreen, audio equalizer, and `Space` / `M` / `F` / `←` / `→` shortcuts) plus quick Snipe, Favorite, Collection, Edit, and Delete actions.
- **Overlay Monitor Picker** — Choose which display receives incoming memes in **Settings → Overlay** (multi-monitor setups). Active overlays move immediately without stealing focus.
- **Timed Do Not Disturb** — Turn on DND for **15 min**, **1 hour**, **3 hours**, or **Until turned off** from the header menu or system tray submenu, with a live countdown and automatic expiry.
- **Sorting, Clickable Tags & Random Roulette** — Sort memes by **Newest**, **Popular**, **Largest**, or **A–Z**; filter with one click on popular `#tags` (also clickable on cards and preview); fire a random meme from the current view or collection.
- **Adaptive Collection Covers & Editing** — Covers now adapt cleanly for 1, 2, 3, and 4+ memes. Owners and admins can edit collection name, description, and public/private visibility anytime.
- **Admin Storage Limit** — Configure total vault disk quota live without restarting from **Settings → Admin → Storage**, with usage meter, presets (`512 MB` – `50 GB`), and live Stats progress bar.
- **Audio Loudness Normalization** — Optional **Normalize loudness** toggle on upload and URL import levels video/audio volume with `ffmpeg` (`loudnorm`).
- **UI & Polish** — Cleaner two-row tabs/search toolbar, custom monochrome sort dropdown, smooth tab transitions, tactile Snipe button press & ripple animation, clear unsupported-format alerts (drag-and-drop, `Ctrl+V`, file picker), and drag-and-drop overlay positioned cleanly below the header.

### Bug Fixes
- **Inactive Overlay Click-Through Fix** — Hidden overlays now strictly enforce `WS_EX_TRANSPARENT`, `HWND_NOTOPMOST`, and off-screen hiding so they never block mouse clicks on the desktop or inside games/apps.
<!-- /en -->

<!-- ru -->
## SNIPE v1.2.0

### Что нового
- **Предпросмотр мемов со своим плеером** — клик по карточке или названию открывает полный просмотр со встроенным монохромным видео/аудиоплеером (пауза, перемотка, повтор, громкость/mute, полный экран, эквалайзер и клавиши `Space` / `M` / `F` / `←` / `→`), а также быстрыми кнопками отправки, избранного, коллекций, редактирования и удаления.
- **Выбор монитора для оверлея** — в **Настройки → Оверлей** можно выбрать, на какой экран прилетают мемы (при 2+ мониторах). Активный оверлей переезжает мгновенно и без потери фокуса.
- **Временный DND (таймер)** — «Не беспокоить» на **15 мин**, **1 час**, **3 часа** или **пока не выключу** из шапки и подменю в трее, с обратным отсчётом и автовыключением.
- **Сортировка, кликабельные теги и «Случайный мем»** — сортировка (**Новые / Популярные / По размеру / А–Я**), быстрый фильтр кликом по `#тегам` и кнопка случайного мема в библиотеке и внутри коллекций.
- **Адаптивные обложки и редактирование коллекций** — сетка обложек подстраивается под 1, 2, 3 и 4+ мема. Можно менять название, описание и приватность коллекции.
- **Лимит общей памяти в админке** — настройка квоты диска на лету без рестарта в **Настройки → Админ → Память** с индикатором заполнения, пресетами (`512 МБ` – `50 ГБ`) и шкалой в **Статистике**.
- **Автонормализация громкости** — опциональный тумблер **«Выровнять громкость»** при загрузке и импорте по ссылке (`ffmpeg loudnorm`).
- **Улучшения интерфейса** — аккуратная двухстрочная панель вкладок и поиска, кастомный выпадающий список сортировки, плавные переходы между вкладками, анимация нажатия на кнопку снайпа, уведомления о неверном формате файла (drag-and-drop, `Ctrl+V`, выбор файла) и плашка drag-and-drop строго ниже хедера.

### Исправления
- **Перехват кликов скрытым оверлеем** — неактивное окно оверлея теперь гарантированно получает `WS_EX_TRANSPARENT`, снимается с `TOPMOST` и уводится за экран, не мешая кликам в окнах и играх.
<!-- /ru -->
