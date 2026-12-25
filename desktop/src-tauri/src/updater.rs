use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

const MAX_UPDATE_BYTES: usize = 150 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    pub stage: &'static str,
    pub downloaded: u64,
    pub total: Option<u64>,
    pub percent: Option<u8>,
}

fn emit_progress(app: &AppHandle, stage: &'static str, downloaded: u64, total: Option<u64>) {
    let percent = total.and_then(|t| {
        if t == 0 {
            None
        } else {
            Some(((downloaded.saturating_mul(100)) / t).min(100) as u8)
        }
    });
    let _ = app.emit(
        "snipe:update-progress",
        UpdateProgressEvent {
            stage,
            downloaded,
            total,
            percent,
        },
    );
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub download_url: Option<String>,
    pub release_notes: String,
    pub html_url: String,
}

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    body: Option<String>,
    html_url: String,
    assets: Vec<GithubAsset>,
}

#[derive(Debug, Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
}

fn is_valid_repo(repo: &str) -> bool {
    let mut parts = repo.split('/');
    let (Some(owner), Some(name), None) = (parts.next(), parts.next(), parts.next()) else {
        return false;
    };
    let ok = |s: &str| {
        !s.is_empty()
            && s.len() <= 100
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    };
    ok(owner) && ok(name)
}

fn parse_semver(raw: &str) -> (u64, u64, u64) {
    let cleaned = raw.trim().trim_start_matches(['v', 'V']);
    let mut it = cleaned.split('.').map(|p| {
        p.chars()
            .take_while(|c| c.is_ascii_digit())
            .collect::<String>()
            .parse::<u64>()
            .unwrap_or(0)
    });
    (
        it.next().unwrap_or(0),
        it.next().unwrap_or(0),
        it.next().unwrap_or(0),
    )
}

#[cfg(target_os = "linux")]
#[derive(Debug, Clone)]
enum LinuxInstallKind {
    AppImage(std::path::PathBuf),
    DebPackage,
    UserBinary(std::path::PathBuf),
    SystemOther,
}

#[cfg(target_os = "linux")]
fn is_dir_writable(dir: &std::path::Path) -> bool {
    let probe = dir.join(format!(".snipe-write-test-{}", std::process::id()));
    match std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(&probe)
    {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

#[cfg(target_os = "linux")]
fn detect_linux_install_kind() -> LinuxInstallKind {
    if let Some(appimage) = std::env::var_os("APPIMAGE") {
        let p = std::path::PathBuf::from(appimage);
        if p.is_file() {
            let resolved = std::fs::canonicalize(&p).unwrap_or(p);
            return LinuxInstallKind::AppImage(resolved);
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        let resolved = std::fs::canonicalize(&exe).unwrap_or(exe);
        let exe_str = resolved.to_string_lossy();
        if let Ok(out) = std::process::Command::new("dpkg")
            .args(["-S", exe_str.as_ref()])
            .output()
        {
            if out.status.success() {
                return LinuxInstallKind::DebPackage;
            }
        }
        if let Some(parent) = resolved.parent() {
            if is_dir_writable(parent) {
                return LinuxInstallKind::UserBinary(resolved);
            }
        }
    }

    LinuxInstallKind::SystemOther
}

#[cfg(target_os = "windows")]
fn is_nsis_install() -> bool {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            return parent.join("uninstall.exe").is_file();
        }
    }
    false
}

#[cfg(target_os = "windows")]
fn is_installer_url(url: &str) -> bool {
    let path = url.split('?').next().unwrap_or(url);
    let name = path.rsplit('/').next().unwrap_or(path).to_ascii_lowercase();
    name.ends_with(".exe") && (name.contains("setup") || name.contains("installer"))
}

fn is_allowed_download_url(url: &str) -> bool {
    url.starts_with("https://github.com/")
        || url.starts_with("https://objects.githubusercontent.com/")
        || url.starts_with("https://release-assets.githubusercontent.com/")
        || url.starts_with("https://github-releases.githubusercontent.com/")
}

#[tauri::command]
pub async fn check_update(repo: String) -> Result<UpdateInfo, String> {
    let repo = repo.trim().to_string();
    if !is_valid_repo(&repo) {
        return Err("Invalid GitHub repository format (expected owner/repo)".to_string());
    }

    let url = format!("https://api.github.com/repos/{}/releases/latest", repo);
    let client = reqwest::Client::builder()
        .user_agent(format!("snipe-desktop/{}", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client.get(&url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("GitHub API returned HTTP {}", resp.status()));
    }

    let release: GithubRelease = resp.json().await.map_err(|e| e.to_string())?;
    let current = env!("CARGO_PKG_VERSION").to_string();
    let latest_clean = release.tag_name.trim().trim_start_matches(['v', 'V']).to_string();
    let update_available = parse_semver(&latest_clean) > parse_semver(&current);

    let preferred_asset = {
        #[cfg(target_os = "windows")]
        {
            if is_nsis_install() {
                release
                    .assets
                    .iter()
                    .find(|a| {
                        let lower = a.name.to_ascii_lowercase();
                        lower.ends_with("-setup.exe")
                            || (lower.ends_with(".exe")
                                && (lower.contains("setup") || lower.contains("installer")))
                    })
                    .or_else(|| {
                        release.assets.iter().find(|a| {
                            let lower = a.name.to_ascii_lowercase();
                            lower == "snipe.exe" || lower == "snipe-portable.exe"
                        })
                    })
                    .or_else(|| {
                        release.assets.iter().find(|a| {
                            let lower = a.name.to_ascii_lowercase();
                            lower.ends_with(".exe")
                                && !lower.contains("setup")
                                && !lower.contains("installer")
                        })
                    })
            } else {
                release
                    .assets
                    .iter()
                    .find(|a| {
                        let lower = a.name.to_ascii_lowercase();
                        lower == "snipe.exe" || lower == "snipe-portable.exe"
                    })
                    .or_else(|| {
                        release.assets.iter().find(|a| {
                            let lower = a.name.to_ascii_lowercase();
                            lower.ends_with(".exe")
                                && !lower.contains("setup")
                                && !lower.contains("installer")
                        })
                    })
            }
        }
        #[cfg(target_os = "linux")]
        {
            match detect_linux_install_kind() {
                LinuxInstallKind::AppImage(_) => release
                    .assets
                    .iter()
                    .find(|a| a.name.to_ascii_lowercase().ends_with(".appimage"))
                    .or_else(|| {
                        release.assets.iter().find(|a| {
                            let lower = a.name.to_ascii_lowercase();
                            lower.ends_with(".tar.gz") && lower.contains("linux")
                        })
                    })
                    .or_else(|| {
                        release
                            .assets
                            .iter()
                            .find(|a| a.name.to_ascii_lowercase().ends_with(".tar.gz"))
                    }),
                LinuxInstallKind::DebPackage => release
                    .assets
                    .iter()
                    .find(|a| a.name.to_ascii_lowercase().ends_with(".deb"))
                    .or_else(|| {
                        release
                            .assets
                            .iter()
                            .find(|a| a.name.to_ascii_lowercase().ends_with(".appimage"))
                    }),
                LinuxInstallKind::UserBinary(_) => release
                    .assets
                    .iter()
                    .find(|a| {
                        let lower = a.name.to_ascii_lowercase();
                        lower.ends_with(".tar.gz") && lower.contains("linux")
                    })
                    .or_else(|| {
                        release
                            .assets
                            .iter()
                            .find(|a| a.name.to_ascii_lowercase().ends_with(".tar.gz"))
                    })
                    .or_else(|| {
                        release
                            .assets
                            .iter()
                            .find(|a| a.name.to_ascii_lowercase().ends_with(".appimage"))
                    }),
                LinuxInstallKind::SystemOther => release
                    .assets
                    .iter()
                    .find(|a| a.name.to_ascii_lowercase().ends_with(".appimage")),
            }
        }
        #[cfg(target_os = "android")]
        {
            release
                .assets
                .iter()
                .find(|a| {
                    let lower = a.name.to_ascii_lowercase();
                    lower.ends_with(".apk") && (lower.contains("arm64") || lower.contains("aarch64"))
                })
                .or_else(|| {
                    release
                        .assets
                        .iter()
                        .find(|a| a.name.to_ascii_lowercase().ends_with(".apk"))
                })
        }
        #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "android")))]
        {
            release.assets.first()
        }
    };

    let download_url = preferred_asset
        .map(|a| a.browser_download_url.clone())
        .filter(|u| is_allowed_download_url(u));

    Ok(UpdateInfo {
        current_version: current,
        latest_version: latest_clean,
        update_available,
        download_url,
        release_notes: release.body.unwrap_or_default(),
        html_url: release.html_url,
    })
}

#[tauri::command]
pub async fn install_update(app: AppHandle, download_url: String) -> Result<(), String> {
    if !is_allowed_download_url(&download_url) {
        return Err("Refusing to download update from untrusted host".to_string());
    }

    emit_progress(&app, "connecting", 0, None);

    let client = reqwest::Client::builder()
        .user_agent(format!("snipe-desktop/{}", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(45))
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {}", e))?;

    let mut resp = client
        .get(&download_url)
        .send()
        .await
        .map_err(|e| format!("Connection failed: {}", e))?;
    if !is_allowed_download_url(resp.url().as_str()) {
        return Err("Update redirect pointed to an untrusted host".to_string());
    }
    if !resp.status().is_success() {
        return Err(format!("Download failed with HTTP {}", resp.status()));
    }

    let total_bytes = resp.content_length();
    if let Some(len) = total_bytes {
        if len as usize > MAX_UPDATE_BYTES {
            return Err("Update binary exceeds maximum allowed size".to_string());
        }
    }

    emit_progress(&app, "downloading", 0, total_bytes);

    let mut bytes: Vec<u8> = match total_bytes {
        Some(len) => Vec::with_capacity((len as usize).min(MAX_UPDATE_BYTES)),
        None => Vec::new(),
    };
    let mut last_emit = Instant::now();
    let mut last_percent: Option<u8> = Some(0);

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Download interrupted: {}", e))?
    {
        if bytes.len().saturating_add(chunk.len()) > MAX_UPDATE_BYTES {
            return Err("Update binary exceeds maximum allowed size".to_string());
        }
        bytes.extend_from_slice(&chunk);
        let downloaded = bytes.len() as u64;
        let cur_percent = total_bytes.and_then(|t| {
            if t == 0 {
                None
            } else {
                Some(((downloaded.saturating_mul(100)) / t).min(100) as u8)
            }
        });
        if last_emit.elapsed() >= Duration::from_millis(80) || cur_percent != last_percent {
            emit_progress(&app, "downloading", downloaded, total_bytes);
            last_emit = Instant::now();
            last_percent = cur_percent;
        }
    }

    let final_size = bytes.len() as u64;
    emit_progress(
        &app,
        "downloading",
        final_size,
        total_bytes.or(Some(final_size)),
    );
    emit_progress(&app, "verifying", final_size, Some(final_size));

    if bytes.is_empty() {
        return Err("Downloaded update file is empty".to_string());
    }
    #[cfg(target_os = "windows")]
    if bytes.len() < 2 || &bytes[..2] != b"MZ" {
        return Err("Downloaded file is not a valid Windows executable".to_string());
    }

    emit_progress(&app, "preparing", final_size, Some(final_size));

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    crate::local_host::shutdown_local_host(&app).await;

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let pid = std::process::id().to_string();

        if is_installer_url(&download_url) {
            let installer_path = std::env::temp_dir().join(format!("snipe-update-{}.exe", pid));
            std::fs::write(&installer_path, &bytes)
                .map_err(|e| format!("Failed to save update file: {}", e))?;
            std::process::Command::new("powershell.exe")
                .args([
                    "-NoProfile",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    "$p = [int]$env:SNIPE_PID; try { Wait-Process -Id $p -Timeout 15 -ErrorAction SilentlyContinue } catch {}; Start-Sleep -Milliseconds 300; Start-Process -FilePath $env:SNIPE_INSTALLER -ArgumentList '/UPDATE','/P','/R' -Wait; Remove-Item -LiteralPath $env:SNIPE_INSTALLER -Force -ErrorAction SilentlyContinue",
                ])
                .env("SNIPE_PID", &pid)
                .env("SNIPE_INSTALLER", &installer_path)
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| format!("Failed to start updater: {}", e))?;
        } else {
            let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let new_exe = current_exe.with_extension("exe.new");
            std::fs::write(&new_exe, &bytes)
                .map_err(|e| format!("Failed to save update file: {}", e))?;
            std::process::Command::new("powershell.exe")
                .args([
                    "-NoProfile",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    "$p = [int]$env:SNIPE_PID; try { Wait-Process -Id $p -Timeout 15 -ErrorAction SilentlyContinue } catch {}; $moved = $false; for ($i = 0; $i -lt 25; $i++) { try { Move-Item -LiteralPath $env:SNIPE_NEW_EXE -Destination $env:SNIPE_CUR_EXE -Force -ErrorAction Stop; $moved = $true; break } catch { Start-Sleep -Milliseconds 400 } }; if ($moved) { Start-Process -FilePath $env:SNIPE_CUR_EXE } else { Start-Process -FilePath $env:SNIPE_NEW_EXE }",
                ])
                .env("SNIPE_PID", &pid)
                .env("SNIPE_NEW_EXE", &new_exe)
                .env("SNIPE_CUR_EXE", &current_exe)
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| format!("Failed to start updater: {}", e))?;
        }
        emit_progress(&app, "restarting", final_size, Some(final_size));
        tokio::time::sleep(Duration::from_millis(250)).await;
        app.exit(0);
    }

    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::PermissionsExt;
        let path_part = download_url.split('?').next().unwrap_or(&download_url);
        let lower_url = path_part.to_ascii_lowercase();
        let is_appimage_url = lower_url.ends_with(".appimage");
        let is_tar_url = lower_url.ends_with(".tar.gz");
        let is_deb_url = lower_url.ends_with(".deb");
        let pid = std::process::id().to_string();
        let is_elf = |b: &[u8]| b.len() >= 4 && &b[..4] == b"\x7fELF";

        match detect_linux_install_kind() {
            LinuxInstallKind::AppImage(target) if is_appimage_url => {
                if !is_elf(&bytes) {
                    return Err("Downloaded file is not a valid Linux AppImage".to_string());
                }
                let new_path = target.with_extension("AppImage.new");
                std::fs::write(&new_path, &bytes)
                    .map_err(|e| format!("Failed to save update file: {}", e))?;
                std::fs::set_permissions(&new_path, std::fs::Permissions::from_mode(0o755))
                    .map_err(|e| format!("Failed to set update permissions: {}", e))?;
                std::process::Command::new("sh")
                    .args([
                        "-c",
                        "p=\"$SNIPE_PID\"; i=0; while kill -0 \"$p\" 2>/dev/null && [ $i -lt 30 ]; do sleep 0.5; i=$((i+1)); done; mv -f \"$SNIPE_NEW\" \"$SNIPE_CUR\" && chmod +x \"$SNIPE_CUR\" && nohup \"$SNIPE_CUR\" >/dev/null 2>&1 &",
                    ])
                    .env("SNIPE_PID", &pid)
                    .env("SNIPE_NEW", &new_path)
                    .env("SNIPE_CUR", &target)
                    .spawn()
                    .map_err(|e| format!("Failed to start updater: {}", e))?;
                emit_progress(&app, "restarting", final_size, Some(final_size));
                tokio::time::sleep(Duration::from_millis(250)).await;
                app.exit(0);
                return Ok(());
            }
            LinuxInstallKind::UserBinary(target) if is_tar_url => {
                let tmp_dir = std::env::temp_dir().join(format!("snipe-update-{}", pid));
                let _ = std::fs::remove_dir_all(&tmp_dir);
                std::fs::create_dir_all(&tmp_dir)
                    .map_err(|e| format!("Failed to create temp directory: {}", e))?;
                let tar_path = tmp_dir.join("snipe.tar.gz");
                std::fs::write(&tar_path, &bytes)
                    .map_err(|e| format!("Failed to save update archive: {}", e))?;
                let extract_status = std::process::Command::new("tar")
                    .args([
                        "-xzf",
                        tar_path.to_str().unwrap_or_default(),
                        "-C",
                        tmp_dir.to_str().unwrap_or_default(),
                    ])
                    .status()
                    .map_err(|e| format!("Failed to extract update archive: {}", e))?;
                if !extract_status.success() {
                    let _ = std::fs::remove_dir_all(&tmp_dir);
                    return Err("Failed to extract update archive".to_string());
                }
                let extracted_bin = tmp_dir.join("snipe");
                let extracted_bytes = std::fs::read(&extracted_bin).map_err(|e| {
                    let _ = std::fs::remove_dir_all(&tmp_dir);
                    format!("Update archive did not contain 'snipe' binary: {}", e)
                })?;
                if !is_elf(&extracted_bytes) {
                    let _ = std::fs::remove_dir_all(&tmp_dir);
                    return Err("Extracted binary is not a valid Linux executable".to_string());
                }
                let new_path = target.with_extension("new");
                std::fs::write(&new_path, &extracted_bytes)
                    .map_err(|e| {
                        let _ = std::fs::remove_dir_all(&tmp_dir);
                        format!("Failed to save update file: {}", e)
                    })?;
                std::fs::set_permissions(&new_path, std::fs::Permissions::from_mode(0o755))
                    .map_err(|e| format!("Failed to set update permissions: {}", e))?;
                let _ = std::fs::remove_dir_all(&tmp_dir);
                std::process::Command::new("sh")
                    .args([
                        "-c",
                        "p=\"$SNIPE_PID\"; i=0; while kill -0 \"$p\" 2>/dev/null && [ $i -lt 30 ]; do sleep 0.5; i=$((i+1)); done; mv -f \"$SNIPE_NEW\" \"$SNIPE_CUR\" && chmod +x \"$SNIPE_CUR\" && nohup \"$SNIPE_CUR\" >/dev/null 2>&1 &",
                    ])
                    .env("SNIPE_PID", &pid)
                    .env("SNIPE_NEW", &new_path)
                    .env("SNIPE_CUR", &target)
                    .spawn()
                    .map_err(|e| format!("Failed to start updater: {}", e))?;
                emit_progress(&app, "restarting", final_size, Some(final_size));
                tokio::time::sleep(Duration::from_millis(250)).await;
                app.exit(0);
                return Ok(());
            }
            LinuxInstallKind::UserBinary(target) if is_appimage_url => {
                if !is_elf(&bytes) {
                    return Err("Downloaded file is not a valid Linux AppImage".to_string());
                }
                let new_path = target.with_extension("new");
                std::fs::write(&new_path, &bytes)
                    .map_err(|e| format!("Failed to save update file: {}", e))?;
                std::fs::set_permissions(&new_path, std::fs::Permissions::from_mode(0o755))
                    .map_err(|e| format!("Failed to set update permissions: {}", e))?;
                std::process::Command::new("sh")
                    .args([
                        "-c",
                        "p=\"$SNIPE_PID\"; i=0; while kill -0 \"$p\" 2>/dev/null && [ $i -lt 30 ]; do sleep 0.5; i=$((i+1)); done; mv -f \"$SNIPE_NEW\" \"$SNIPE_CUR\" && chmod +x \"$SNIPE_CUR\" && nohup \"$SNIPE_CUR\" >/dev/null 2>&1 &",
                    ])
                    .env("SNIPE_PID", &pid)
                    .env("SNIPE_NEW", &new_path)
                    .env("SNIPE_CUR", &target)
                    .spawn()
                    .map_err(|e| format!("Failed to start updater: {}", e))?;
                emit_progress(&app, "restarting", final_size, Some(final_size));
                tokio::time::sleep(Duration::from_millis(250)).await;
                app.exit(0);
                return Ok(());
            }
            LinuxInstallKind::DebPackage if is_deb_url => {
                if !bytes.starts_with(b"!<arch>\n") {
                    return Err("Downloaded file is not a valid .deb package".to_string());
                }
                let deb_path = std::env::temp_dir().join(format!("snipe-update-{}.deb", pid));
                std::fs::write(&deb_path, &bytes)
                    .map_err(|e| format!("Failed to save .deb package: {}", e))?;
                let has_pkexec = std::process::Command::new("sh")
                    .args(["-c", "command -v pkexec >/dev/null 2>&1"])
                    .status()
                    .map(|s| s.success())
                    .unwrap_or(false);
                if has_pkexec {
                    std::process::Command::new("sh")
                        .args([
                            "-c",
                            "p=\"$SNIPE_PID\"; i=0; while kill -0 \"$p\" 2>/dev/null && [ $i -lt 30 ]; do sleep 0.5; i=$((i+1)); done; (pkexec apt-get install -y --reinstall \"$SNIPE_DEB\" || pkexec dpkg -i \"$SNIPE_DEB\"); rm -f \"$SNIPE_DEB\"; nohup snipe >/dev/null 2>&1 &",
                        ])
                        .env("SNIPE_PID", &pid)
                        .env("SNIPE_DEB", &deb_path)
                        .spawn()
                        .map_err(|e| format!("Failed to start package installer: {}", e))?;
                    emit_progress(&app, "restarting", final_size, Some(final_size));
                    tokio::time::sleep(Duration::from_millis(250)).await;
                    app.exit(0);
                    return Ok(());
                } else {
                    let _ = std::process::Command::new("xdg-open")
                        .arg(&deb_path)
                        .spawn();
                    return Ok(());
                }
            }
            _ => {
                let _ = std::process::Command::new("xdg-open")
                    .arg(&download_url)
                    .spawn();
            }
        }
    }

    #[cfg(target_os = "android")]
    {
        let _ = app;
        let _ = bytes;
        return Err("Download the APK from the release link".to_string());
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "android")))]
    {
        let _ = app;
        let _ = bytes;
    }

    #[cfg(not(target_os = "android"))]
    Ok(())
}
