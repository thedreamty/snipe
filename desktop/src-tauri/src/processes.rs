use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveProcessInfo {
    pub exe_name: String,
    pub window_title: String,
}

#[cfg(target_os = "windows")]
mod win {
    use std::{collections::HashSet, path::Path};

    use windows_sys::Win32::{
        Foundation::{CloseHandle, HWND, LPARAM},
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
                TH32CS_SNAPPROCESS,
            },
            Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION},
        },
        UI::WindowsAndMessaging::{
            EnumWindows, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
            IsWindowVisible,
        },
    };
    use windows_sys::core::BOOL;

    use super::ActiveProcessInfo;

    struct CollectCtx {
        seen: HashSet<String>,
        items: Vec<ActiveProcessInfo>,
    }

    fn exe_name_for_pid(pid: u32) -> Option<String> {
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return None;
            }
            let mut buf = vec![0u16; 1024];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len);
            CloseHandle(handle);
            if ok == 0 || len == 0 {
                return None;
            }
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            Path::new(&full)
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
        }
    }

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        unsafe {
            if IsWindowVisible(hwnd) == 0 {
                return 1;
            }
            let title_len = GetWindowTextLengthW(hwnd);
            if title_len <= 0 {
                return 1;
            }
            let mut title_buf = vec![0u16; (title_len + 1) as usize];
            let copied = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
            if copied <= 0 {
                return 1;
            }
            let title = String::from_utf16_lossy(&title_buf[..copied as usize])
                .trim()
                .to_string();
            if title.is_empty() {
                return 1;
            }

            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == 0 {
                return 1;
            }

            let Some(exe_name) = exe_name_for_pid(pid) else {
                return 1;
            };
            let lower = exe_name.to_lowercase();
            if lower == "snipe.exe" || lower == "explorer.exe" || lower == "applicationframehost.exe"
            {
                return 1;
            }

            let ctx = &mut *(lparam as *mut CollectCtx);
            if ctx.seen.insert(lower) {
                ctx.items.push(ActiveProcessInfo {
                    exe_name,
                    window_title: title,
                });
            }
            1
        }
    }

    pub fn list_visible_processes() -> Vec<ActiveProcessInfo> {
        let mut ctx = CollectCtx {
            seen: HashSet::new(),
            items: Vec::new(),
        };
        unsafe {
            EnumWindows(Some(enum_proc), (&mut ctx as *mut CollectCtx) as LPARAM);
        }
        ctx.items
            .sort_by(|a, b| a.exe_name.to_lowercase().cmp(&b.exe_name.to_lowercase()));
        ctx.items
    }

    pub fn is_any_excluded_running(excluded: &[String]) -> bool {
        if excluded.is_empty() {
            return false;
        }
        let targets: HashSet<String> = excluded
            .iter()
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty())
            .collect();
        if targets.is_empty() {
            return false;
        }

        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap.is_null() || snap == (-1isize as _) {
                return false;
            }
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut found = false;
            if Process32FirstW(snap, &mut entry) != 0 {
                loop {
                    let end = entry
                        .szExeFile
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.szExeFile.len());
                    let name = String::from_utf16_lossy(&entry.szExeFile[..end]).to_lowercase();
                    if targets.contains(&name) {
                        found = true;
                        break;
                    }
                    if Process32NextW(snap, &mut entry) == 0 {
                        break;
                    }
                }
            }
            CloseHandle(snap);
            found
        }
    }
}

#[cfg(target_os = "linux")]
mod linux {
    use std::{collections::HashSet, fs, os::unix::fs::MetadataExt, path::Path};

    use super::ActiveProcessInfo;

    const IGNORED_EXACT: &[&str] = &[
        "snipe",
        "bash",
        "sh",
        "zsh",
        "fish",
        "dash",
        "cat",
        "head",
        "tail",
        "grep",
        "awk",
        "sed",
        "ps",
        "sleep",
        "systemd",
        "dbus-daemon",
        "dbus-broker",
        "dbus-broker-lau",
        "pipewire",
        "wireplumber",
        "pulseaudio",
        "dconf-service",
        "bwrap",
        "gjs",
        "ssh-agent",
        "gpg-agent",
        "localsearch-3",
        "mutter-x11-fram",
        "arch-update-tra",
        "hidamari-server",
        "hidamari-systra",
        "hidamari-player",
        "gdm-wayland-ses",
        "gdm-x-session",
        "xwayland",
        "xorg",
    ];

    const IGNORED_PREFIXES: &[&str] = &[
        "gsd-",
        "gvfs",
        "ibus-",
        "at-spi",
        "gnome-",
        "mutter",
        "xdg-",
        "dbus-",
        "flatpak-",
        "webkit",
        "kded",
        "kwin",
        "plasma",
        "evolution-",
        "tracker-",
        "systemd-",
        "pipewire-",
    ];

    fn is_ignored_name(lower: &str) -> bool {
        if lower.is_empty() {
            return true;
        }
        if IGNORED_EXACT.iter().any(|ig| lower == *ig) {
            return true;
        }
        if IGNORED_PREFIXES.iter().any(|p| lower.starts_with(p)) {
            return true;
        }
        false
    }

    fn process_exe_path(pid_path: &Path) -> Option<String> {
        let exe = fs::read_link(pid_path.join("exe")).ok()?;
        let s = exe.to_string_lossy().trim_end_matches(" (deleted)").trim().to_string();
        if s.is_empty() {
            None
        } else {
            Some(s)
        }
    }

    fn basename_any_sep(raw: &str) -> Option<String> {
        let clean = raw.trim().trim_end_matches(" (deleted)").trim();
        if clean.is_empty() {
            return None;
        }
        let part = clean.rsplit(['/', '\\']).next().unwrap_or(clean).trim();
        if part.is_empty() {
            None
        } else {
            Some(part.to_string())
        }
    }

    fn cmdline_first_basename(pid_path: &Path) -> Option<String> {
        let data = fs::read(pid_path.join("cmdline")).ok()?;
        if data.is_empty() {
            return None;
        }
        let first = data.split(|&b| b == 0).next()?;
        let s = String::from_utf8_lossy(first);
        basename_any_sep(&s)
    }

    fn process_name(pid_path: &Path) -> Option<String> {
        if let Some(cmd) = cmdline_first_basename(pid_path) {
            if cmd.to_ascii_lowercase().ends_with(".exe") {
                return Some(cmd);
            }
        }
        if let Some(exe) = process_exe_path(pid_path) {
            if let Some(name) = basename_any_sep(&exe) {
                return Some(name);
            }
        }
        let comm = fs::read_to_string(pid_path.join("comm")).ok()?;
        let clean = comm.trim();
        if clean.is_empty() {
            None
        } else {
            Some(clean.to_string())
        }
    }

    fn list_x11_windows() -> Option<Vec<ActiveProcessInfo>> {
        use x11rb::connection::Connection;
        use x11rb::protocol::xproto::{AtomEnum, ConnectionExt, Window};
        use x11rb::rust_connection::RustConnection;

        let (conn, screen_num) = RustConnection::connect(None).ok()?;
        let screen = conn.setup().roots.get(screen_num)?;
        let root = screen.root;

        let atom_client_list = conn.intern_atom(false, b"_NET_CLIENT_LIST").ok()?.reply().ok()?.atom;
        let atom_wm_name = conn.intern_atom(false, b"_NET_WM_NAME").ok()?.reply().ok()?.atom;
        let atom_utf8 = conn.intern_atom(false, b"UTF8_STRING").ok()?.reply().ok()?.atom;
        let atom_wm_pid = conn.intern_atom(false, b"_NET_WM_PID").ok()?.reply().ok()?.atom;
        let atom_win_type = conn.intern_atom(false, b"_NET_WM_WINDOW_TYPE").ok()?.reply().ok()?.atom;
        let atom_desktop = conn.intern_atom(false, b"_NET_WM_WINDOW_TYPE_DESKTOP").ok()?.reply().ok()?.atom;
        let atom_dock = conn.intern_atom(false, b"_NET_WM_WINDOW_TYPE_DOCK").ok()?.reply().ok()?.atom;

        let list_reply = conn
            .get_property(false, root, atom_client_list, AtomEnum::WINDOW, 0, 1024)
            .ok()?
            .reply()
            .ok()?;
        let windows: Vec<Window> = list_reply.value32()?.collect();

        let mut seen = HashSet::new();
        let mut items = Vec::new();

        for win in windows {
            // Skip desktop wallpaper & dock/panel windows
            if let Ok(wt_cookie) = conn.get_property(false, win, atom_win_type, AtomEnum::ATOM, 0, 16) {
                if let Ok(wt_reply) = wt_cookie.reply() {
                    if let Some(atoms) = wt_reply.value32() {
                        let skip = atoms.into_iter().any(|a| a == atom_desktop || a == atom_dock);
                        if skip {
                            continue;
                        }
                    }
                }
            }

            let pid = conn
                .get_property(false, win, atom_wm_pid, AtomEnum::CARDINAL, 0, 1)
                .ok()
                .and_then(|c| c.reply().ok())
                .and_then(|r| r.value32()?.next());

            let title = conn
                .get_property(false, win, atom_wm_name, atom_utf8, 0, 256)
                .ok()
                .and_then(|c| c.reply().ok())
                .map(|r| String::from_utf8_lossy(&r.value).trim().to_string())
                .filter(|s| !s.is_empty())
                .or_else(|| {
                    conn.get_property(false, win, AtomEnum::WM_NAME, AtomEnum::STRING, 0, 256)
                        .ok()
                        .and_then(|c| c.reply().ok())
                        .map(|r| String::from_utf8_lossy(&r.value).trim().to_string())
                        .filter(|s| !s.is_empty())
                });

            let Some(pid) = pid else {
                continue;
            };
            let proc_path = Path::new("/proc").join(pid.to_string());
            let Some(exe_name) = process_name(&proc_path) else {
                continue;
            };
            let lower = exe_name.to_lowercase();
            if lower == "snipe" || lower.starts_with("snipe-") || lower.contains("snipe.appimage") {
                continue;
            }
            if seen.insert(lower) {
                items.push(ActiveProcessInfo {
                    exe_name: exe_name.clone(),
                    window_title: title.unwrap_or(exe_name),
                });
            }
        }

        items.sort_by(|a, b| a.exe_name.to_lowercase().cmp(&b.exe_name.to_lowercase()));
        Some(items)
    }

    pub fn list_visible_processes() -> Vec<ActiveProcessInfo> {
        if let Some(x11_items) = list_x11_windows() {
            if !x11_items.is_empty() {
                return x11_items;
            }
        }

        let my_uid = fs::metadata("/proc/self").map(|m| m.uid()).ok();
        let Ok(entries) = fs::read_dir("/proc") else {
            return Vec::new();
        };

        let mut seen = HashSet::new();
        let mut items = Vec::new();

        for entry in entries.flatten() {
            let file_name = entry.file_name();
            let Some(pid_str) = file_name.to_str() else {
                continue;
            };
            if !pid_str.chars().all(|c| c.is_ascii_digit()) {
                continue;
            }
            let path = entry.path();
            if let Some(uid) = my_uid {
                if let Ok(meta) = fs::metadata(&path) {
                    if meta.uid() != uid {
                        continue;
                    }
                }
            }
            if let Some(exe_full) = process_exe_path(&path) {
                if exe_full.starts_with("/usr/lib/") || exe_full.starts_with("/lib/") {
                    continue;
                }
            }
            let Some(name) = process_name(&path) else {
                continue;
            };
            let lower = name.to_lowercase();
            if is_ignored_name(&lower) {
                continue;
            }
            if seen.insert(lower) {
                items.push(ActiveProcessInfo {
                    exe_name: name.clone(),
                    window_title: name,
                });
            }
        }

        items.sort_by(|a, b| a.exe_name.to_lowercase().cmp(&b.exe_name.to_lowercase()));
        items
    }

    pub fn is_any_excluded_running(excluded: &[String]) -> bool {
        if excluded.is_empty() {
            return false;
        }
        let targets: HashSet<String> = excluded
            .iter()
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty())
            .collect();
        if targets.is_empty() {
            return false;
        }
        let Ok(entries) = fs::read_dir("/proc") else {
            return false;
        };

        for entry in entries.flatten() {
            let file_name = entry.file_name();
            let Some(pid_str) = file_name.to_str() else {
                continue;
            };
            if !pid_str.chars().all(|c| c.is_ascii_digit()) {
                continue;
            }
            let path = entry.path();
            if let Ok(comm) = fs::read_to_string(path.join("comm")) {
                if targets.contains(&comm.trim().to_lowercase()) {
                    return true;
                }
            }
            if let Some(exe) = process_exe_path(&path).and_then(|s| basename_any_sep(&s)) {
                if targets.contains(&exe.to_lowercase()) {
                    return true;
                }
            }
            if let Some(cmd) = cmdline_first_basename(&path) {
                if targets.contains(&cmd.to_lowercase()) {
                    return true;
                }
            }
        }
        false
    }
}

pub fn list_visible_processes() -> Vec<ActiveProcessInfo> {
    #[cfg(target_os = "windows")]
    {
        win::list_visible_processes()
    }
    #[cfg(target_os = "linux")]
    {
        linux::list_visible_processes()
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        Vec::new()
    }
}

pub fn is_any_excluded_running(excluded: &[String]) -> bool {
    #[cfg(target_os = "windows")]
    {
        win::is_any_excluded_running(excluded)
    }
    #[cfg(target_os = "linux")]
    {
        linux::is_any_excluded_running(excluded)
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = excluded;
        false
    }
}
