#[cfg(target_os = "windows")]
mod win {
    use std::{
        collections::HashMap,
        sync::atomic::{AtomicBool, Ordering},
        time::Duration,
    };

    use windows::{
        core::{Interface, HSTRING},
        Win32::{
            Media::Audio::{
                eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator,
                MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
            },
            System::Com::{
                CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL,
                COINIT_MULTITHREADED,
            },
        },
    };
    use windows_sys::Win32::{
        Foundation::CloseHandle,
        System::Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
            TH32CS_SNAPPROCESS,
        },
    };

    static BURST_RUNNING: AtomicBool = AtomicBool::new(false);
    static WATCHER_STARTED: AtomicBool = AtomicBool::new(false);

    fn build_parent_map() -> HashMap<u32, u32> {
        let mut map = HashMap::new();
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap.is_null() || snap == (-1isize as _) {
                return map;
            }
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            if Process32FirstW(snap, &mut entry) != 0 {
                loop {
                    map.insert(entry.th32ProcessID, entry.th32ParentProcessID);
                    if Process32NextW(snap, &mut entry) == 0 {
                        break;
                    }
                }
            }
            CloseHandle(snap);
        }
        map
    }

    fn is_in_tree(mut pid: u32, root_pid: u32, parents: &HashMap<u32, u32>) -> bool {
        if pid == 0 {
            return false;
        }
        for _ in 0..8 {
            if pid == root_pid {
                return true;
            }
            match parents.get(&pid) {
                Some(&parent) if parent != pid && parent != 0 => pid = parent,
                _ => return false,
            }
        }
        false
    }

    pub fn tag_snipe_audio_sessions() {
        let Ok(exe_path) = std::env::current_exe() else {
            return;
        };
        let icon_path = HSTRING::from(format!("{},0", exe_path.to_string_lossy()));
        let display_name = HSTRING::from("SNIPE");
        let root_pid = std::process::id();
        let parents = build_parent_map();

        unsafe {
            let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
            let should_uninit = hr.is_ok();

            let _ = (|| -> windows::core::Result<()> {
                let enumerator: IMMDeviceEnumerator =
                    CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
                let devices = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
                let dev_count = devices.GetCount()?;

                for d in 0..dev_count {
                    let Ok(device) = devices.Item(d) else {
                        continue;
                    };
                    let Ok(manager) =
                        device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None)
                    else {
                        continue;
                    };
                    let Ok(sessions) = manager.GetSessionEnumerator() else {
                        continue;
                    };
                    let Ok(sess_count) = sessions.GetCount() else {
                        continue;
                    };
                    for s in 0..sess_count {
                        let Ok(ctrl) = sessions.GetSession(s) else {
                            continue;
                        };
                        let Ok(ctrl2) = ctrl.cast::<IAudioSessionControl2>() else {
                            continue;
                        };
                        let Ok(pid) = ctrl2.GetProcessId() else {
                            continue;
                        };
                        if is_in_tree(pid, root_pid, &parents) {
                            let _ = ctrl.SetDisplayName(&display_name, std::ptr::null());
                            let _ = ctrl.SetIconPath(&icon_path, std::ptr::null());
                        }
                    }
                }
                Ok(())
            })();

            if should_uninit {
                CoUninitialize();
            }
        }
    }

    pub fn spawn_audio_branding_burst() {
        if BURST_RUNNING
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }
        std::thread::spawn(|| {
            for wait_ms in [200u64, 600, 1200] {
                std::thread::sleep(Duration::from_millis(wait_ms));
                tag_snipe_audio_sessions();
            }
            BURST_RUNNING.store(false, Ordering::SeqCst);
        });
    }

    pub fn start_audio_branding_watcher() {
        if WATCHER_STARTED
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }
        std::thread::spawn(|| loop {
            tag_snipe_audio_sessions();
            std::thread::sleep(Duration::from_secs(4));
        });
    }
}

pub fn spawn_audio_branding_burst() {
    #[cfg(target_os = "windows")]
    win::spawn_audio_branding_burst();
}

pub fn start_audio_branding_watcher() {
    #[cfg(target_os = "windows")]
    win::start_audio_branding_watcher();
}
