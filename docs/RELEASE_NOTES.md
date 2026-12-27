<!-- en -->
## SNIPE v1.3.1

### Fixes
- **Video Trimming** — Fixed trimming end-to-end on both client and server:
  - Fixed pointer capture, edge-handle clipping, and accidental seek on release in the trimmer UI, plus wider touch targets on mobile.
  - Added extension fallback when browsers or WebViews omit the video/audio MIME type.
  - Hardened server-side `ffmpeg` trimming (`-nostdin`, even dimensions, `yuv420p`, audio fallback on silent clips, fast stream-copy for long cuts) and returned clear errors instead of silently uploading the full untrimmed video.
- **Linux Release Assets** — Stopped uploading helper `linuxdeploy-*.AppImage` files alongside the SNIPE AppImage.
<!-- /en -->

<!-- ru -->
## SNIPE v1.3.1

### Исправления
- **Обрезка видео** — исправлена работа обрезки на клиенте и сервере:
  - Исправлен захват указателя, обрезанные крайние ползунки и случайная перемотка при отпускании; увеличена зона нажатия для телефонов.
  - Добавлено определение видео/аудио по расширению файла, если браузер или WebView не передаёт MIME-тип.
  - Улучшена серверная обрезка через `ffmpeg` (`-nostdin`, чётные размеры, `yuv420p`, откат при отсутствии звука, быстрый stream-copy для длинных роликов) и возврат понятной ошибки вместо тихой загрузки необрезанного видео.
- **Файлы релиза для Linux** — из релиза убраны служебные файлы `linuxdeploy-*.AppImage`.
<!-- /ru -->
