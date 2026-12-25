// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("GDK_BACKEND").is_none() && std::env::var_os("DISPLAY").is_some() {
            // Prefer X11/XWayland on Linux so overlay supports exact positioning,
            // always-on-top stacking, and click-through on GNOME/Mutter; falls back
            // to Wayland automatically if X11 is unavailable.
            unsafe {
                std::env::set_var("GDK_BACKEND", "x11,wayland");
            }
        }
    }
    snipe_desktop_lib::run()
}
