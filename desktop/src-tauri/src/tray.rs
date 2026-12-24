use tauri::{
    image::Image,
    menu::{CheckMenuItem, IconMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    AppHandle, Manager, Wry,
};

use crate::{DndState, LangState};

const ICON_SIZE: usize = 16;

fn blank_badge() -> Vec<u8> {
    let mut px = vec![0u8; ICON_SIZE * ICON_SIZE * 4];
    for y in 0..ICON_SIZE {
        for x in 0..ICON_SIZE {
            // Rounded square badge (r = 3)
            let dx = if x < 3 {
                3 - x
            } else if x > 12 {
                x - 12
            } else {
                0
            };
            let dy = if y < 3 {
                3 - y
            } else if y > 12 {
                y - 12
            } else {
                0
            };
            let dist_sq = dx * dx + dy * dy;
            if dist_sq <= 10 {
                let idx = (y * ICON_SIZE + x) * 4;
                let is_border = x == 0 || x == 15 || y == 0 || y == 15 || dist_sq >= 7;
                if is_border {
                    px[idx] = 255;
                    px[idx + 1] = 255;
                    px[idx + 2] = 255;
                    px[idx + 3] = 52;
                } else {
                    px[idx] = 18;
                    px[idx + 1] = 18;
                    px[idx + 2] = 18;
                    px[idx + 3] = 240;
                }
            }
        }
    }
    px
}

fn set_px(px: &mut [u8], x: usize, y: usize, a: u8) {
    if x >= ICON_SIZE || y >= ICON_SIZE {
        return;
    }
    let idx = (y * ICON_SIZE + x) * 4;
    let src_a = a as f32 / 255.0;
    let dst_a = px[idx + 3] as f32 / 255.0;
    let out_a = src_a + dst_a * (1.0 - src_a);
    if out_a <= 0.0 {
        return;
    }
    px[idx] = ((242.0 * src_a + px[idx] as f32 * dst_a * (1.0 - src_a)) / out_a) as u8;
    px[idx + 1] = ((242.0 * src_a + px[idx + 1] as f32 * dst_a * (1.0 - src_a)) / out_a) as u8;
    px[idx + 2] = ((242.0 * src_a + px[idx + 2] as f32 * dst_a * (1.0 - src_a)) / out_a) as u8;
    px[idx + 3] = (out_a * 255.0) as u8;
}

fn icon_open() -> Image<'static> {
    let mut px = blank_badge();
    // Window frame outline
    for x in 4..=11 {
        set_px(&mut px, x, 4, 245);
        set_px(&mut px, x, 5, 245);
        set_px(&mut px, x, 11, 220);
    }
    for y in 4..=11 {
        set_px(&mut px, 4, y, 220);
        set_px(&mut px, 11, y, 220);
    }
    Image::new_owned(px, ICON_SIZE as u32, ICON_SIZE as u32)
}

fn icon_skip() -> Image<'static> {
    let mut px = blank_badge();
    // Play triangle (left)
    for x in 4..=8 {
        let half = 8 - x;
        let top = 7usize.saturating_sub(half / 2 + usize::from(x == 4));
        let bot = 8 + half / 2 + usize::from(x == 4);
        for y in top..=bot {
            if (4..=11).contains(&y) {
                set_px(&mut px, x, y, 245);
            }
        }
    }
    // Right skip bar
    for y in 4..=11 {
        set_px(&mut px, 10, y, 245);
        set_px(&mut px, 11, y, 245);
    }
    Image::new_owned(px, ICON_SIZE as u32, ICON_SIZE as u32)
}

fn icon_clear() -> Image<'static> {
    let mut px = blank_badge();
    // Crisp bold X
    for i in 0..=7 {
        let a = 4 + i;
        let b = 11 - i;
        set_px(&mut px, a, a, 245);
        set_px(&mut px, a, b, 245);
        if a + 1 <= 11 {
            set_px(&mut px, a + 1, a, 120);
            set_px(&mut px, a + 1, b, 120);
        }
    }
    Image::new_owned(px, ICON_SIZE as u32, ICON_SIZE as u32)
}

fn icon_quit() -> Image<'static> {
    let mut px = blank_badge();
    // Power ring
    let cx = 7.5f32;
    let cy = 8.5f32;
    for y in 3..=12 {
        for x in 3..=12 {
            let dx = x as f32 - cx;
            let dy = y as f32 - cy;
            let d = (dx * dx + dy * dy).sqrt();
            if (2.9..=4.1).contains(&d) && !(y <= 6 && (6..=9).contains(&x)) {
                set_px(&mut px, x, y, 235);
            }
        }
    }
    // Top stem
    for y in 3..=7 {
        set_px(&mut px, 7, y, 250);
        set_px(&mut px, 8, y, 250);
    }
    Image::new_owned(px, ICON_SIZE as u32, ICON_SIZE as u32)
}

pub fn build_tray_menu(app: &AppHandle, lang: &str, dnd_checked: bool) -> tauri::Result<Menu<Wry>> {
    let is_ru = lang.starts_with("ru");
    let header_text = format!("SNIPE v{}", env!("CARGO_PKG_VERSION"));
    let show_text = if is_ru { "Открыть SNIPE" } else { "Open SNIPE" };
    let dnd_text = if is_ru { "Не беспокоить" } else { "Do Not Disturb" };
    let dnd_for_text = if is_ru { "Не беспокоить на..." } else { "DND for..." };
    let dnd_15m_text = if is_ru { "15 минут" } else { "15 minutes" };
    let dnd_1h_text = if is_ru { "1 час" } else { "1 hour" };
    let dnd_3h_text = if is_ru { "3 часа" } else { "3 hours" };
    let skip_text = if is_ru { "Пропустить мем" } else { "Skip Current Meme" };
    let stop_text = if is_ru { "Очистить очередь" } else { "Clear Queue" };
    let quit_text = if is_ru { "Выйти" } else { "Quit" };

    let header = MenuItem::with_id(app, "header", header_text, false, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let show_item = IconMenuItem::with_id(app, "show", show_text, true, Some(icon_open()), None::<&str>)?;
    let dnd_item = CheckMenuItem::with_id(app, "dnd", dnd_text, true, dnd_checked, None::<&str>)?;
    let dnd_15m = MenuItem::with_id(app, "dnd_15m", dnd_15m_text, true, None::<&str>)?;
    let dnd_1h = MenuItem::with_id(app, "dnd_1h", dnd_1h_text, true, None::<&str>)?;
    let dnd_3h = MenuItem::with_id(app, "dnd_3h", dnd_3h_text, true, None::<&str>)?;
    let dnd_sub = Submenu::with_items(app, dnd_for_text, true, &[&dnd_15m, &dnd_1h, &dnd_3h])?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let skip_item = IconMenuItem::with_id(app, "skip", skip_text, true, Some(icon_skip()), None::<&str>)?;
    let stop_item = IconMenuItem::with_id(app, "stop", stop_text, true, Some(icon_clear()), None::<&str>)?;
    let sep3 = PredefinedMenuItem::separator(app)?;
    let quit_item = IconMenuItem::with_id(app, "quit", quit_text, true, Some(icon_quit()), None::<&str>)?;

    Menu::with_items(
        app,
        &[
            &header,
            &sep1,
            &show_item,
            &dnd_item,
            &dnd_sub,
            &sep2,
            &skip_item,
            &stop_item,
            &sep3,
            &quit_item,
        ],
    )
}

pub fn refresh_tray_menu(app: &AppHandle) {
    let dnd_checked = app
        .state::<DndState>()
        .0
        .load(std::sync::atomic::Ordering::Relaxed);
    let lang = app
        .state::<LangState>()
        .0
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "ru".to_string());

    if let Some(tray) = app.tray_by_id("main-tray") {
        if let Ok(menu) = build_tray_menu(app, &lang, dnd_checked) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}
