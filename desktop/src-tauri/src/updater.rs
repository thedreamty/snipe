use serde::{Deserialize, Serialize};
use tauri::AppHandle;

const MAX_UPDATE_BYTES: usize = 60 * 1024 * 1024;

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

fn is_nsis_install() -> bool {
    #[cfg(target_os = "windows")]
    {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(parent) = exe.parent() {
                return parent.join("uninstall.exe").is_file();
            }
        }
        false
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

fn is_installer_url(url: &str) -> bool {
    let path = url.split('?').next().unwrap_or(url);
    let name = path.rsplit('/').next().unwrap_or(path).to_ascii_lowercase();
    name.ends_with(".exe") && (name.contains("setup") || name.contains("installer"))
}

fn is_allowed_download_url(url: &str) -> bool {
    url.starts_with("https://github.com/")
        || url.starts_with("https://objects.githubusercontent.com/")
        || url.starts_with("https://release-assets.githubusercontent.com/")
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

    let is_installer = is_nsis_install();
    let preferred_asset = if is_installer {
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

    let client = reqwest::Client::builder()
        .user_agent(format!("snipe-desktop/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| e.to_string())?;

    let mut resp = client
        .get(&download_url)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !is_allowed_download_url(resp.url().as_str()) {
        return Err("Update redirect pointed to an untrusted host".to_string());
    }
    if !resp.status().is_success() {
        return Err(format!("Download failed with HTTP {}", resp.status()));
    }

    if let Some(len) = resp.content_length() {
        if len as usize > MAX_UPDATE_BYTES {
            return Err("Update binary exceeds maximum allowed size".to_string());
        }
    }

    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
        if bytes.len().saturating_add(chunk.len()) > MAX_UPDATE_BYTES {
            return Err("Update binary exceeds maximum allowed size".to_string());
        }
        bytes.extend_from_slice(&chunk);
    }
    if bytes.len() < 2 || &bytes[..2] != b"MZ" {
        return Err("Downloaded file is not a valid Windows executable".to_string());
    }

    crate::local_host::shutdown_local_host_blocking(&app);

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let pid = std::process::id().to_string();

        if is_installer_url(&download_url) {
            let installer_path = std::env::temp_dir().join(format!("snipe-update-{}.exe", pid));
            std::fs::write(&installer_path, &bytes).map_err(|e| e.to_string())?;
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
                .map_err(|e| e.to_string())?;
        } else {
            let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let new_exe = current_exe.with_extension("exe.new");
            std::fs::write(&new_exe, &bytes).map_err(|e| e.to_string())?;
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
                .map_err(|e| e.to_string())?;
        }
        app.exit(0);
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        let _ = bytes;
    }

    Ok(())
}
