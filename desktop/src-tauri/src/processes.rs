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

pub fn list_visible_processes() -> Vec<ActiveProcessInfo> {
    #[cfg(target_os = "windows")]
    {
        win::list_visible_processes()
    }
    #[cfg(not(target_os = "windows"))]
    {
        Vec::new()
    }
}

pub fn is_any_excluded_running(excluded: &[String]) -> bool {
    #[cfg(target_os = "windows")]
    {
        win::is_any_excluded_running(excluded)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = excluded;
        false
    }
}
