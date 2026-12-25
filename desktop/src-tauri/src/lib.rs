#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod audio_session;
mod config_store;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod local_host;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod processes;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod tray;
mod updater;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::{
    collections::VecDeque,
    str::FromStr,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Mutex,
    },
};

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use serde::{Deserialize, Serialize};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri::{
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, State, WindowEvent,
};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop_core {
    use super::*;

pub const OVERLAY_W: i32 = 460;
pub const OVERLAY_H: i32 = 380;
pub const MARGIN: i32 = 16;

pub(crate) struct DndState(pub AtomicBool);
struct ClickToCloseState(AtomicBool);
struct CloseToTrayState(AtomicBool);
pub(crate) struct LangState(pub Mutex<String>);
struct MaxQueueState(AtomicUsize);
struct OverlayMonitorState(Mutex<Option<String>>);
struct ExcludedProcessesState(Mutex<Vec<String>>);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub name: String,
    pub label: String,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

#[derive(Default)]
struct OverlayQueue {
    current: Option<(OverlayPayload, String)>,
    pending: VecDeque<(OverlayPayload, String)>,
}

struct OverlayQueueState(Mutex<OverlayQueue>);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyConfig {
    pub skip: String,
    pub stop_all: String,
    pub toggle_dnd: String,
    pub toggle_window: String,
}

impl Default for HotkeyConfig {
    fn default() -> Self {
        Self {
            skip: "Ctrl+Alt+X".to_string(),
            stop_all: "Ctrl+Alt+Backspace".to_string(),
            toggle_dnd: "Ctrl+Alt+D".to_string(),
            toggle_window: "Ctrl+Alt+S".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyStatus {
    pub skip_ok: bool,
    pub stop_all_ok: bool,
    pub toggle_dnd_ok: bool,
    pub toggle_window_ok: bool,
    pub errors: Vec<String>,
}

#[derive(Default)]
struct ActiveHotkeys {
    skip: Option<Shortcut>,
    stop_all: Option<Shortcut>,
    toggle_dnd: Option<Shortcut>,
    toggle_window: Option<Shortcut>,
}

struct HotkeyState(Mutex<ActiveHotkeys>);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayPayload {
    pub media_url: String,
    pub media_kind: String,
    pub sender_name: String,
    pub title: String,
    pub caption: String,
    pub volume: f32,
    pub image_duration_ms: u64,
    #[serde(default = "default_one")]
    pub scale: f32,
    #[serde(default = "default_one")]
    pub opacity: f32,
}

fn default_one() -> f32 {
    1.0
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayPlayEvent {
    pub payload: OverlayPayload,
    pub position: String,
    pub queue_len: usize,
    pub click_to_close: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayAppearanceEvent {
    pub scale: f32,
    pub opacity: f32,
    pub position: String,
}

fn random_unit_pair() -> (f64, f64) {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let h1 = RandomState::new().build_hasher().finish();
    let h2 = RandomState::new().build_hasher().finish();
    let fx = (h1 as f64) / (u64::MAX as f64);
    let fy = (h2 as f64) / (u64::MAX as f64);
    (fx.clamp(0.0, 1.0), fy.clamp(0.0, 1.0))
}

fn resolve_random_position(position: &str) -> String {
    if position == "random" {
        let (fx, fy) = random_unit_pair();
        format!("random:{:.4}:{:.4}", fx, fy)
    } else {
        position.to_string()
    }
}

fn compute_overlay_rect(
    window: &tauri::WebviewWindow,
    monitor_name: Option<&str>,
    position: &str,
    logical_w: f64,
    logical_h: f64,
) -> Option<(i32, i32, i32, i32)> {
    let selected = monitor_name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|target| {
            let monitors = window.available_monitors().ok()?;
            monitors.into_iter().enumerate().find_map(|(idx, m)| {
                let by_name = m.name().map(|n| n.as_str()) == Some(target);
                let by_fallback = format!("display-{}", idx) == target;
                if by_name || by_fallback {
                    Some(m)
                } else {
                    None
                }
            })
        });
    let monitor = match selected {
        Some(m) => m,
        None => window.primary_monitor().ok()??,
    };
    let scale = monitor.scale_factor();
    let size = monitor.size();
    let pos = monitor.position();
    let w = (logical_w * scale) as i32;
    let h = (logical_h * scale) as i32;
    let margin = (MARGIN as f64 * scale) as i32;
    let top_margin = if cfg!(target_os = "linux") {
        (40.0 * scale) as i32
    } else {
        margin
    };

    let (x, y) = match position {
        "top-left" => (pos.x + margin, pos.y + top_margin),
        "top-center" => (pos.x + (size.width as i32 - w) / 2, pos.y + top_margin),
        "bottom-left" => (pos.x + margin, pos.y + size.height as i32 - h - margin * 2),
        "bottom-center" => (
            pos.x + (size.width as i32 - w) / 2,
            pos.y + size.height as i32 - h - margin * 2,
        ),
        "bottom-right" => (
            pos.x + size.width as i32 - w - margin,
            pos.y + size.height as i32 - h - margin * 2,
        ),
        "center" => (
            pos.x + (size.width as i32 - w) / 2,
            pos.y + (size.height as i32 - h) / 2,
        ),
        p if p == "random" || p.starts_with("random:") => {
            let (fx, fy) = if let Some(rest) = p.strip_prefix("random:") {
                let mut parts = rest.split(':');
                let px = parts.next().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.5);
                let py = parts.next().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.5);
                (px.clamp(0.0, 1.0), py.clamp(0.0, 1.0))
            } else {
                random_unit_pair()
            };
            let max_x = (size.width as i32 - w - margin * 2).max(0);
            let max_y = (size.height as i32 - h - top_margin - margin * 2).max(0);
            (
                pos.x + margin + (max_x as f64 * fx).round() as i32,
                pos.y + top_margin + (max_y as f64 * fy).round() as i32,
            )
        }
        _ => (pos.x + size.width as i32 - w - margin, pos.y + top_margin),
    };
    Some((x, y, w, h))
}

#[cfg(target_os = "windows")]
fn set_overlay_ex_style(window: &tauri::WebviewWindow, click_through: bool) {
    use windows_sys::Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
            WS_EX_TRANSPARENT,
        },
    };
    let _ = window.set_ignore_cursor_events(click_through);
    if let Ok(raw) = window.hwnd() {
        let hwnd = raw.0 as HWND;
        unsafe {
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let mut next = ex | (WS_EX_NOACTIVATE as isize) | (WS_EX_TOOLWINDOW as isize);
            if click_through {
                next |= WS_EX_TRANSPARENT as isize;
            } else {
                next &= !(WS_EX_TRANSPARENT as isize);
            }
            if next != ex {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn set_overlay_ex_style(window: &tauri::WebviewWindow, click_through: bool) {
    let _ = window.set_ignore_cursor_events(click_through);
}

#[cfg(target_os = "windows")]
fn hide_overlay_completely(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{
            SetWindowPos, ShowWindow, HWND_NOTOPMOST, SWP_HIDEWINDOW, SWP_NOACTIVATE,
            SWP_NOOWNERZORDER, SWP_NOSIZE, SW_HIDE,
        },
    };
    set_overlay_ex_style(window, true);
    if let Ok(raw) = window.hwnd() {
        let hwnd = raw.0 as HWND;
        unsafe {
            ShowWindow(hwnd, SW_HIDE);
            SetWindowPos(
                hwnd,
                HWND_NOTOPMOST,
                -32000,
                -32000,
                0,
                0,
                SWP_HIDEWINDOW | SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_NOSIZE,
            );
        }
    }
    let _ = window.hide();
}

#[cfg(not(target_os = "windows"))]
fn hide_overlay_completely(window: &tauri::WebviewWindow) {
    let _ = window.hide();
}

#[cfg(target_os = "windows")]
fn show_overlay_no_activate(
    window: &tauri::WebviewWindow,
    monitor_name: Option<&str>,
    position: &str,
    logical_w: f64,
    logical_h: f64,
    click_to_close: bool,
) {
    use windows_sys::Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{
            SetWindowPos, ShowWindow, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOOWNERZORDER,
            SWP_SHOWWINDOW, SW_SHOWNOACTIVATE,
        },
    };
    set_overlay_ex_style(window, !click_to_close);
    if let (Ok(raw), Some((x, y, w, h))) = (
        window.hwnd(),
        compute_overlay_rect(window, monitor_name, position, logical_w, logical_h),
    ) {
        let hwnd = raw.0 as HWND;
        unsafe {
            ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                x,
                y,
                w,
                h,
                SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER,
            );
        }
    } else {
        let _ = window.set_size(LogicalSize::new(logical_w, logical_h));
        if let Some((x, y, _, _)) =
            compute_overlay_rect(window, monitor_name, position, logical_w, logical_h)
        {
            let _ = window.set_position(PhysicalPosition::new(x, y));
        }
    }
}

#[cfg(target_os = "linux")]
fn configure_linux_overlay_gtk(window: &tauri::WebviewWindow) {
    use gtk::prelude::{GtkWindowExt, WidgetExt};
    let w = window.clone();
    let _ = window.run_on_main_thread(move || {
        if let Ok(gtk_win) = w.gtk_window() {
            gtk_win.set_type_hint(gdk::WindowTypeHint::Notification);
            gtk_win.set_accept_focus(false);
            gtk_win.set_focus_on_map(false);
            gtk_win.set_skip_taskbar_hint(true);
            gtk_win.set_skip_pager_hint(true);
            gtk_win.set_keep_above(true);
            gtk_win.stick();
            if let Some(gdk_win) = gtk_win.window() {
                gdk_win.set_keep_above(true);
                gdk_win.raise();
            }
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn show_overlay_no_activate(
    window: &tauri::WebviewWindow,
    monitor_name: Option<&str>,
    position: &str,
    logical_w: f64,
    logical_h: f64,
    click_to_close: bool,
) {
    #[cfg(target_os = "linux")]
    configure_linux_overlay_gtk(window);
    let _ = window.set_size(LogicalSize::new(logical_w, logical_h));
    let rect = compute_overlay_rect(window, monitor_name, position, logical_w, logical_h);
    if let Some((x, y, _, _)) = rect {
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
    let _ = window.show();
    let _ = window.set_always_on_top(true);
    if let Some((x, y, _, _)) = rect {
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
    #[cfg(target_os = "linux")]
    configure_linux_overlay_gtk(window);
    set_overlay_ex_style(window, !click_to_close);
}

#[cfg(target_os = "windows")]
fn reposition_overlay_no_activate(
    window: &tauri::WebviewWindow,
    monitor_name: Option<&str>,
    position: &str,
    logical_w: f64,
    logical_h: f64,
) {
    use windows_sys::Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOOWNERZORDER},
    };
    if let (Ok(raw), Some((x, y, w, h))) = (
        window.hwnd(),
        compute_overlay_rect(window, monitor_name, position, logical_w, logical_h),
    ) {
        let hwnd = raw.0 as HWND;
        unsafe {
            SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                x,
                y,
                w,
                h,
                SWP_NOACTIVATE | SWP_NOOWNERZORDER,
            );
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn reposition_overlay_no_activate(
    window: &tauri::WebviewWindow,
    monitor_name: Option<&str>,
    position: &str,
    logical_w: f64,
    logical_h: f64,
) {
    let _ = window.set_size(LogicalSize::new(logical_w, logical_h));
    if let Some((x, y, _, _)) =
        compute_overlay_rect(window, monitor_name, position, logical_w, logical_h)
    {
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
    let _ = window.set_always_on_top(true);
    #[cfg(target_os = "linux")]
    configure_linux_overlay_gtk(window);
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        if main.is_visible().unwrap_or(false) {
            let _ = main.hide();
        } else {
            let _ = main.show();
            let _ = main.unminimize();
            let _ = main.set_focus();
        }
    }
}

fn show_and_emit(app: &AppHandle, payload: OverlayPayload, position: String, queue_len: usize) {
    let click_to_close = app.state::<ClickToCloseState>().0.load(Ordering::Relaxed);
    let monitor_name = app
        .state::<OverlayMonitorState>()
        .0
        .lock()
        .ok()
        .and_then(|g| g.clone());
    let user_scale = payload.scale.clamp(0.5, 1.5) as f64;
    let logical_w = (OVERLAY_W as f64 * user_scale).round();
    let logical_h = (OVERLAY_H as f64 * user_scale).round();
    if let Some(overlay) = app.get_webview_window("overlay") {
        show_overlay_no_activate(
            &overlay,
            monitor_name.as_deref(),
            &position,
            logical_w,
            logical_h,
            click_to_close,
        );
        let _ = overlay.emit(
            "snipe:play",
            OverlayPlayEvent {
                payload,
                position,
                queue_len,
                click_to_close,
            },
        );
        audio_session::spawn_audio_branding_burst();
    }
}

fn advance_queue(app: &AppHandle) {
    let next_item = {
        let queue_state = app.state::<OverlayQueueState>();
        let Ok(mut q) = queue_state.0.lock() else {
            return;
        };
        if let Some(next) = q.pending.pop_front() {
            let resolved_pos = resolve_random_position(&next.1);
            q.current = Some((next.0.clone(), resolved_pos.clone()));
            Some((next.0, resolved_pos, q.pending.len()))
        } else {
            q.current = None;
            None
        }
    };

    if let Some((payload, position, remaining)) = next_item {
        show_and_emit(app, payload, position, remaining);
    } else if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.emit("snipe:stop", ());
        hide_overlay_completely(&overlay);
    }
}

fn clear_queue_and_hide(app: &AppHandle) {
    {
        let queue_state = app.state::<OverlayQueueState>();
        if let Ok(mut q) = queue_state.0.lock() {
            q.pending.clear();
            q.current = None;
        }
    }
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.emit("snipe:stop", ());
        hide_overlay_completely(&overlay);
    }
}

fn apply_shortcuts(app: &AppHandle, config: &HotkeyConfig) -> HotkeyStatus {
    let _ = app.global_shortcut().unregister_all();
    let mut errors = Vec::new();

    let register_one = |label: &str, combo: &str, errs: &mut Vec<String>| -> (Option<Shortcut>, bool) {
        let trimmed = combo.trim();
        if trimmed.is_empty() {
            return (None, true);
        }
        match Shortcut::from_str(trimmed) {
            Ok(sc) => match app.global_shortcut().register(sc) {
                Ok(_) => (Some(sc), true),
                Err(e) => {
                    errs.push(format!("{} ({}): {}", label, trimmed, e));
                    (None, false)
                }
            },
            Err(e) => {
                errs.push(format!("{} ({}): {}", label, trimmed, e));
                (None, false)
            }
        }
    };

    let (skip, skip_ok) = register_one("Skip", &config.skip, &mut errors);
    let (stop_all, stop_all_ok) = register_one("Stop all", &config.stop_all, &mut errors);
    let (toggle_dnd, toggle_dnd_ok) = register_one("Toggle DND", &config.toggle_dnd, &mut errors);
    let (toggle_window, toggle_window_ok) =
        register_one("Toggle window", &config.toggle_window, &mut errors);

    if let Ok(mut active) = app.state::<HotkeyState>().0.lock() {
        *active = ActiveHotkeys {
            skip,
            stop_all,
            toggle_dnd,
            toggle_window,
        };
    }

    HotkeyStatus {
        skip_ok,
        stop_all_ok,
        toggle_dnd_ok,
        toggle_window_ok,
        errors,
    }
}

#[tauri::command]
fn trigger_overlay(
    app: AppHandle,
    dnd: State<'_, DndState>,
    max_queue: State<'_, MaxQueueState>,
    excluded: State<'_, ExcludedProcessesState>,
    queue_state: State<'_, OverlayQueueState>,
    mut payload: OverlayPayload,
    position: String,
) -> Result<(), String> {
    let url_ok = payload.media_url.starts_with("https://")
        || payload.media_url.starts_with("http://");
    if !url_ok {
        return Err("Invalid media URL scheme".to_string());
    }
    payload.volume = payload.volume.clamp(0.0, 1.0);
    payload.scale = payload.scale.clamp(0.5, 1.5);
    payload.opacity = payload.opacity.clamp(0.1, 1.0);

    if payload.caption != "Overlay test" {
        if dnd.0.load(Ordering::Relaxed) {
            return Ok(());
        }
        if let Ok(list) = excluded.0.lock() {
            if processes::is_any_excluded_running(&list) {
                return Ok(());
            }
        }
    }

    let limit = max_queue.0.load(Ordering::Relaxed).clamp(1, 50);
    let action = {
        let mut q = queue_state.0.lock().map_err(|_| "Queue lock failed")?;
        if q.current.is_none() {
            let resolved_pos = resolve_random_position(&position);
            q.current = Some((payload.clone(), resolved_pos.clone()));
            Some(Ok(resolved_pos))
        } else if 1 + q.pending.len() >= limit {
            return Ok(());
        } else {
            q.pending.push_back((payload.clone(), position.clone()));
            Some(Err(q.pending.len()))
        }
    };

    match action {
        Some(Ok(resolved_pos)) => show_and_emit(&app, payload, resolved_pos, 0),
        Some(Err(len)) => {
            if let Some(overlay) = app.get_webview_window("overlay") {
                let _ = overlay.emit("snipe:queue-updated", len);
            }
        }
        None => {}
    }

    Ok(())
}

#[tauri::command]
fn overlay_finished(app: AppHandle) -> Result<(), String> {
    advance_queue(&app);
    Ok(())
}

#[tauri::command]
fn skip_overlay(app: AppHandle) -> Result<(), String> {
    advance_queue(&app);
    Ok(())
}

#[tauri::command]
fn hide_overlay(app: AppHandle) -> Result<(), String> {
    clear_queue_and_hide(&app);
    Ok(())
}

#[tauri::command]
fn reset_overlay_state(app: AppHandle) -> Result<(), String> {
    clear_queue_and_hide(&app);
    Ok(())
}

#[tauri::command]
fn set_dnd(app: AppHandle, dnd: State<'_, DndState>, enabled: bool) -> Result<(), String> {
    dnd.0.store(enabled, Ordering::Relaxed);
    tray::refresh_tray_menu(&app);
    Ok(())
}

#[tauri::command]
fn set_close_to_tray(flag: State<'_, CloseToTrayState>, enabled: bool) -> Result<(), String> {
    flag.0.store(enabled, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
fn set_max_queue(
    app: AppHandle,
    max_queue: State<'_, MaxQueueState>,
    queue_state: State<'_, OverlayQueueState>,
    limit: usize,
) -> Result<(), String> {
    let clamped = limit.clamp(1, 50);
    max_queue.0.store(clamped, Ordering::Relaxed);
    let max_pending = clamped.saturating_sub(1);
    let updated_len = {
        let mut q = queue_state.0.lock().map_err(|_| "Queue lock failed")?;
        if q.pending.len() > max_pending {
            q.pending.truncate(max_pending);
            Some(q.pending.len())
        } else {
            None
        }
    };
    if let Some(len) = updated_len {
        if let Some(overlay) = app.get_webview_window("overlay") {
            let _ = overlay.emit("snipe:queue-updated", len);
        }
    }
    Ok(())
}

#[tauri::command]
fn set_overlay_volume(
    app: AppHandle,
    queue_state: State<'_, OverlayQueueState>,
    volume: f32,
) -> Result<(), String> {
    let v = volume.clamp(0.0, 1.0);
    if let Ok(mut q) = queue_state.0.lock() {
        if let Some(ref mut cur) = q.current {
            cur.0.volume = v;
        }
        for item in q.pending.iter_mut() {
            item.0.volume = v;
        }
    }
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.emit("snipe:volume-changed", v);
    }
    Ok(())
}

#[tauri::command]
fn set_overlay_appearance(
    app: AppHandle,
    queue_state: State<'_, OverlayQueueState>,
    scale: f32,
    opacity: f32,
    position: Option<String>,
) -> Result<(), String> {
    let s = scale.clamp(0.5, 1.5);
    let o = opacity.clamp(0.4, 1.0);
    let active_pos = {
        let mut q = queue_state.0.lock().map_err(|_| "Queue lock failed")?;
        let mut cur_pos_out: Option<String> = None;
        if let Some((ref mut cur_payload, ref mut cur_pos)) = q.current {
            cur_payload.scale = s;
            cur_payload.opacity = o;
            if let Some(ref p) = position {
                if p == "random" {
                    if !cur_pos.starts_with("random:") {
                        *cur_pos = resolve_random_position(p);
                    }
                } else {
                    *cur_pos = p.clone();
                }
            }
            cur_pos_out = Some(cur_pos.clone());
        }
        for item in q.pending.iter_mut() {
            item.0.scale = s;
            item.0.opacity = o;
            if let Some(ref p) = position {
                item.1 = p.clone();
            }
        }
        cur_pos_out
    };
    if let Some(pos) = active_pos {
        let monitor_name = app
            .state::<OverlayMonitorState>()
            .0
            .lock()
            .ok()
            .and_then(|g| g.clone());
        if let Some(overlay) = app.get_webview_window("overlay") {
            let logical_w = (OVERLAY_W as f64 * s as f64).round();
            let logical_h = (OVERLAY_H as f64 * s as f64).round();
            reposition_overlay_no_activate(
                &overlay,
                monitor_name.as_deref(),
                &pos,
                logical_w,
                logical_h,
            );
            let _ = overlay.emit(
                "snipe:appearance-changed",
                OverlayAppearanceEvent {
                    scale: s,
                    opacity: o,
                    position: pos,
                },
            );
        }
    }
    Ok(())
}

#[tauri::command]
fn list_monitors(app: AppHandle) -> Vec<MonitorInfo> {
    let primary = app.primary_monitor().ok().flatten();
    let Ok(monitors) = app.available_monitors() else {
        return Vec::new();
    };
    monitors
        .into_iter()
        .enumerate()
        .map(|(idx, m)| {
            let size = m.size();
            let pos = m.position();
            let is_primary = primary.as_ref().is_some_and(|p| {
                p.name() == m.name() && p.position() == pos && p.size() == size
            });
            let name = m
                .name()
                .cloned()
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| format!("display-{}", idx));
            let label = format!("#{} ({}×{})", idx + 1, size.width, size.height);
            MonitorInfo {
                name,
                label,
                width: size.width,
                height: size.height,
                scale_factor: m.scale_factor(),
                is_primary,
            }
        })
        .collect()
}

#[tauri::command]
fn set_overlay_monitor(
    app: AppHandle,
    monitor_state: State<'_, OverlayMonitorState>,
    queue_state: State<'_, OverlayQueueState>,
    monitor_name: Option<String>,
) -> Result<(), String> {
    let normalized = monitor_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Ok(mut g) = monitor_state.0.lock() {
        *g = normalized.clone();
    }
    let active = queue_state
        .0
        .lock()
        .ok()
        .and_then(|q| q.current.as_ref().map(|(p, pos)| (p.scale, pos.clone())));
    if let Some((scale, pos)) = active {
        if let Some(overlay) = app.get_webview_window("overlay") {
            let logical_w = (OVERLAY_W as f64 * scale.clamp(0.5, 1.5) as f64).round();
            let logical_h = (OVERLAY_H as f64 * scale.clamp(0.5, 1.5) as f64).round();
            reposition_overlay_no_activate(
                &overlay,
                normalized.as_deref(),
                &pos,
                logical_w,
                logical_h,
            );
        }
    }
    Ok(())
}

#[tauri::command]
fn set_tray_lang(app: AppHandle, lang_state: State<'_, LangState>, lang: String) -> Result<(), String> {
    let normalized = if lang.trim().to_lowercase().starts_with("ru") {
        "ru"
    } else {
        "en"
    };
    if let Ok(mut g) = lang_state.0.lock() {
        *g = normalized.to_string();
    }
    tray::refresh_tray_menu(&app);
    Ok(())
}

#[tauri::command]
fn set_click_to_close(
    app: AppHandle,
    flag: State<'_, ClickToCloseState>,
    queue_state: State<'_, OverlayQueueState>,
    enabled: bool,
) -> Result<(), String> {
    flag.0.store(enabled, Ordering::Relaxed);
    let has_active = queue_state
        .0
        .lock()
        .map(|q| q.current.is_some())
        .unwrap_or(false);
    if has_active {
        if let Some(overlay) = app.get_webview_window("overlay") {
            set_overlay_ex_style(&overlay, !enabled);
        }
    }
    Ok(())
}

#[tauri::command]
fn update_shortcuts(app: AppHandle, config: HotkeyConfig) -> Result<HotkeyStatus, String> {
    Ok(apply_shortcuts(&app, &config))
}

#[tauri::command]
fn list_active_processes() -> Vec<processes::ActiveProcessInfo> {
    processes::list_visible_processes()
}

#[tauri::command]
fn set_excluded_processes(
    excluded: State<'_, ExcludedProcessesState>,
    processes_list: Vec<String>,
) -> Result<(), String> {
    let mut guard = excluded.0.lock().map_err(|_| "Lock failed")?;
    *guard = processes_list
        .into_iter()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    Ok(())
}

#[cfg(target_os = "linux")]
fn linux_autostart_file() -> Option<std::path::PathBuf> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".config")))?;
    Some(base.join("autostart").join("snipe.desktop"))
}

#[cfg(target_os = "linux")]
fn linux_exec_path() -> Result<std::path::PathBuf, String> {
    if let Some(appimage) = std::env::var_os("APPIMAGE") {
        let p = std::path::PathBuf::from(appimage);
        if p.is_file() {
            return Ok(p);
        }
    }
    std::env::current_exe().map_err(|e| e.to_string())
}

#[cfg(target_os = "linux")]
fn write_linux_autostart(
    path: &std::path::Path,
    exe: &std::path::Path,
    minimized: bool,
) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let exec_line = if minimized {
        format!("\"{}\" --minimized", exe.to_string_lossy())
    } else {
        format!("\"{}\"", exe.to_string_lossy())
    };
    let content = format!(
        "[Desktop Entry]\nType=Application\nName=SNIPE\nExec={}\nTerminal=false\nX-GNOME-Autostart-enabled=true\n",
        exec_line
    );
    std::fs::write(path, content).map_err(|e| e.to_string())
}

#[cfg(target_os = "windows")]
const RUN_KEY_PATH: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";

#[cfg(target_os = "windows")]
fn sync_autostart_path() {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
    use winreg::RegKey;
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok(key) = hkcu.open_subkey_with_flags(RUN_KEY_PATH, KEY_READ | KEY_WRITE) {
        if let Ok(existing) = key.get_value::<String, _>("SNIPE") {
            let minimized = existing.contains("--minimized");
            if let Ok(exe) = std::env::current_exe() {
                let desired = if minimized {
                    format!("\"{}\" --minimized", exe.to_string_lossy())
                } else {
                    format!("\"{}\"", exe.to_string_lossy())
                };
                if existing != desired {
                    let _ = key.set_value("SNIPE", &desired);
                }
            }
        }
    }
}

#[cfg(target_os = "linux")]
fn sync_autostart_path() {
    if let Some(path) = linux_autostart_file() {
        if path.is_file() {
            let minimized = std::fs::read_to_string(&path)
                .map(|c| c.contains("--minimized"))
                .unwrap_or(false);
            if let Ok(exe) = linux_exec_path() {
                let _ = write_linux_autostart(&path, &exe, minimized);
            }
        }
    }
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn sync_autostart_path() {}

fn cleanup_stale_update_artifact() {
    if let Ok(exe) = std::env::current_exe() {
        let is_new = exe
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("new"));
        if !is_new {
            let stale_win = exe.with_extension("exe.new");
            if stale_win.is_file() {
                let _ = std::fs::remove_file(stale_win);
            }
            let stale_generic = exe.with_extension("new");
            if stale_generic.is_file() {
                let _ = std::fs::remove_file(stale_generic);
            }
        }
    }
    #[cfg(target_os = "linux")]
    if let Some(appimage) = std::env::var_os("APPIMAGE") {
        let base = std::path::PathBuf::from(appimage);
        for ext in ["new", "AppImage.new"] {
            let stale = base.with_extension(ext);
            if stale.is_file() {
                let _ = std::fs::remove_file(stale);
            }
        }
    }
}

#[cfg(target_os = "linux")]
fn configure_linux_webview_autoplay(window: &tauri::WebviewWindow) {
    use webkit2gtk::{SettingsExt, WebViewExt};
    let _ = window.with_webview(|wv| {
        if let Some(settings) = wv.inner().settings() {
            settings.set_media_playback_requires_user_gesture(false);
            settings.set_enable_webaudio(true);
        }
    });
}

#[tauri::command]
fn get_autostart() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok(key) = hkcu.open_subkey(RUN_KEY_PATH) {
            let val: Result<String, _> = key.get_value("SNIPE");
            return Ok(val.is_ok());
        }
        Ok(false)
    }
    #[cfg(target_os = "linux")]
    {
        Ok(linux_autostart_file().is_some_and(|p| p.is_file()))
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        Ok(false)
    }
}

#[tauri::command]
fn get_autostart_minimized() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok(key) = hkcu.open_subkey(RUN_KEY_PATH) {
            if let Ok(val) = key.get_value::<String, _>("SNIPE") {
                return Ok(val.contains("--minimized"));
            }
        }
        Ok(false)
    }
    #[cfg(target_os = "linux")]
    {
        if let Some(path) = linux_autostart_file() {
            if let Ok(content) = std::fs::read_to_string(path) {
                return Ok(content.contains("--minimized"));
            }
        }
        Ok(false)
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        Ok(false)
    }
}

#[tauri::command]
fn set_autostart(enabled: bool, minimized: Option<bool>) -> Result<(), String> {
    let start_min = minimized.unwrap_or(false);
    #[cfg(target_os = "windows")]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = hkcu
            .create_subkey(RUN_KEY_PATH)
            .map_err(|e| e.to_string())?;
        if enabled {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let value = if start_min {
                format!("\"{}\" --minimized", exe.to_string_lossy())
            } else {
                format!("\"{}\"", exe.to_string_lossy())
            };
            key.set_value("SNIPE", &value).map_err(|e| e.to_string())?;
        } else {
            let _ = key.delete_value("SNIPE");
        }
        Ok(())
    }
    #[cfg(target_os = "linux")]
    {
        let Some(path) = linux_autostart_file() else {
            return Err("Could not resolve XDG autostart path".to_string());
        };
        if enabled {
            let exe = linux_exec_path()?;
            write_linux_autostart(&path, &exe, start_min)
        } else {
            if path.is_file() {
                let _ = std::fs::remove_file(path);
            }
            Ok(())
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = (enabled, start_min);
        Ok(())
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.show();
                let _ = main.unminimize();
                let _ = main.set_focus();
            }
        }))
        .manage(DndState(AtomicBool::new(false)))
        .manage(ClickToCloseState(AtomicBool::new(false)))
        .manage(CloseToTrayState(AtomicBool::new(true)))
        .manage(LangState(Mutex::new("ru".to_string())))
        .manage(MaxQueueState(AtomicUsize::new(10)))
        .manage(OverlayMonitorState(Mutex::new(None)))
        .manage(local_host::LocalHostState::default())
        .manage(ExcludedProcessesState(Mutex::new(Vec::new())))
        .manage(OverlayQueueState(Mutex::new(OverlayQueue::default())))
        .manage(HotkeyState(Mutex::new(ActiveHotkeys::default())))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    let (is_skip, is_stop, is_dnd, is_toggle) = {
                        let hs = app.state::<HotkeyState>();
                        let Ok(active) = hs.0.lock() else {
                            return;
                        };
                        (
                            active.skip.as_ref() == Some(shortcut),
                            active.stop_all.as_ref() == Some(shortcut),
                            active.toggle_dnd.as_ref() == Some(shortcut),
                            active.toggle_window.as_ref() == Some(shortcut),
                        )
                    };

                    if is_skip {
                        advance_queue(app);
                    } else if is_stop {
                        clear_queue_and_hide(app);
                    } else if is_dnd {
                        let dnd = app.state::<DndState>();
                        let next = !dnd.0.load(Ordering::Relaxed);
                        dnd.0.store(next, Ordering::Relaxed);
                        tray::refresh_tray_menu(app);
                        let _ = app.emit("snipe:dnd-changed", next);
                    } else if is_toggle {
                        toggle_main_window(app);
                    }
                })
                .build(),
        )
        .setup(move |app| {
            sync_autostart_path();
            cleanup_stale_update_artifact();

            if let Some(overlay) = app.get_webview_window("overlay") {
                hide_overlay_completely(&overlay);
                #[cfg(target_os = "linux")]
                {
                    configure_linux_overlay_gtk(&overlay);
                    configure_linux_webview_autoplay(&overlay);
                }
            }

            if let Some(main) = app.get_webview_window("main") {
                #[cfg(target_os = "linux")]
                configure_linux_webview_autoplay(&main);
                let start_minimized = std::env::args().any(|a| a == "--minimized");
                if !start_minimized {
                    let _ = main.show();
                }
                let main_handle = main.clone();
                let app_handle = app.handle().clone();
                main.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        let stay = app_handle
                            .state::<CloseToTrayState>()
                            .0
                            .load(Ordering::Relaxed);
                        if stay {
                            api.prevent_close();
                            let _ = main_handle.hide();
                        } else {
                            local_host::shutdown_local_host_blocking(&app_handle);
                            app_handle.exit(0);
                        }
                    }
                });
            }

            let _ = apply_shortcuts(app.handle(), &HotkeyConfig::default());

            let menu = tray::build_tray_menu(app.handle(), "ru", false)?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&menu)
                .tooltip("SNIPE")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(main) = app.get_webview_window("main") {
                            let _ = main.show();
                            let _ = main.unminimize();
                            let _ = main.set_focus();
                        }
                    }
                    "dnd" => {
                        let dnd = app.state::<DndState>();
                        let next = !dnd.0.load(Ordering::Relaxed);
                        dnd.0.store(next, Ordering::Relaxed);
                        tray::refresh_tray_menu(app);
                        let _ = app.emit("snipe:dnd-changed", next);
                    }
                    "dnd_15m" | "dnd_1h" | "dnd_3h" => {
                        let minutes: u64 = match event.id.as_ref() {
                            "dnd_15m" => 15,
                            "dnd_1h" => 60,
                            _ => 180,
                        };
                        app.state::<DndState>().0.store(true, Ordering::Relaxed);
                        tray::refresh_tray_menu(app);
                        let _ = app.emit("snipe:dnd-timed", minutes);
                    }
                    "skip" => {
                        advance_queue(app);
                    }
                    "stop" => {
                        clear_queue_and_hide(app);
                    }
                    "quit" => {
                        local_host::shutdown_local_host_blocking(app);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        toggle_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let _ = tray_builder.build(app)?;
            audio_session::start_audio_branding_watcher();

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            trigger_overlay,
            overlay_finished,
            skip_overlay,
            hide_overlay,
            reset_overlay_state,
            set_dnd,
            set_close_to_tray,
            set_max_queue,
            set_overlay_volume,
            set_overlay_appearance,
            list_monitors,
            set_overlay_monitor,
            set_tray_lang,
            set_click_to_close,
            update_shortcuts,
            get_autostart,
            get_autostart_minimized,
            set_autostart,
            crate::get_app_version,
            crate::get_device_info,
            crate::open_external_url,
            crate::config_store::load_app_config,
            crate::config_store::save_app_config,
            crate::config_store::open_config_dir,
            list_active_processes,
            set_excluded_processes,
            crate::updater::check_update,
            crate::updater::install_update,
            local_host::get_local_host_status,
            local_host::start_local_host,
            local_host::stop_local_host,
            local_host::open_local_host_data_dir
        ])
        .run(tauri::generate_context!())
        .expect("error while running SNIPE desktop");
}
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub(crate) use desktop_core::{DndState, LangState};

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DeviceInfo {
    name: String,
    platform: &'static str,
}

#[tauri::command]
fn get_device_info() -> DeviceInfo {
    #[cfg(target_os = "windows")]
    {
        let name = std::env::var("COMPUTERNAME")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Windows PC".to_string());
        DeviceInfo {
            name,
            platform: "windows",
        }
    }
    #[cfg(target_os = "linux")]
    {
        let name = std::fs::read_to_string("/etc/hostname")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| {
                std::env::var("HOSTNAME")
                    .ok()
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
            })
            .unwrap_or_else(|| "Linux PC".to_string());
        DeviceInfo {
            name,
            platform: "linux",
        }
    }
    #[cfg(target_os = "android")]
    {
        let name = std::process::Command::new("getprop")
            .arg("ro.product.model")
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Android".to_string());
        DeviceInfo {
            name,
            platform: "android",
        }
    }
    #[cfg(target_os = "macos")]
    {
        DeviceInfo {
            name: "Mac".to_string(),
            platform: "macos",
        }
    }
    #[cfg(target_os = "ios")]
    {
        DeviceInfo {
            name: "iPhone".to_string(),
            platform: "ios",
        }
    }
    #[cfg(not(any(
        target_os = "windows",
        target_os = "linux",
        target_os = "android",
        target_os = "macos",
        target_os = "ios"
    )))]
    {
        DeviceInfo {
            name: "Device".to_string(),
            platform: "web",
        }
    }
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    let allowed = trimmed.starts_with("https://github.com/")
        && trimmed.len() <= 512
        && !trimmed.chars().any(|c| c.is_whitespace() || c.is_control());
    if !allowed {
        return Err("URL not allowed".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("cmd.exe")
            .args(["/C", "start", "", trimmed])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn run() {
    desktop_core::run();
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_app_version,
            get_device_info,
            open_external_url,
            config_store::load_app_config,
            config_store::save_app_config,
            updater::check_update,
            updater::install_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running SNIPE mobile");
}
