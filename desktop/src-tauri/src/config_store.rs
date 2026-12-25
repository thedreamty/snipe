use std::{
    collections::BTreeMap,
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

const CONFIG_FILENAME: &str = "config.json";
const BACKUP_FILENAME: &str = "config.json.bak";
const CORRUPT_FILENAME: &str = "config.json.corrupt";
const TEMP_FILENAME: &str = "config.json.tmp";

fn default_schema_version() -> u32 {
    1
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedConfig {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub app_version: String,
    #[serde(default)]
    pub updated_at: u64,
    #[serde(default)]
    pub entries: BTreeMap<String, String>,
    #[serde(flatten)]
    pub extra: serde_json::Map<String, serde_json::Value>,
}

fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map_err(|e| format!("Failed to resolve config directory: {}", e))
}

#[cfg(unix)]
fn set_private_mode(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
}

#[cfg(not(unix))]
fn set_private_mode(_path: &Path) {}

fn read_config_file(path: &Path) -> Result<PersistedConfig, String> {
    let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str::<PersistedConfig>(&raw).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn load_app_config(app: AppHandle) -> Result<Option<PersistedConfig>, String> {
    let dir = config_dir(&app)?;
    let main_path = dir.join(CONFIG_FILENAME);
    let backup_path = dir.join(BACKUP_FILENAME);

    if main_path.is_file() {
        match read_config_file(&main_path) {
            Ok(cfg) => return Ok(Some(cfg)),
            Err(_) => {
                // Preserve corrupted file for inspection instead of wiping it
                let corrupt_path = dir.join(CORRUPT_FILENAME);
                let _ = fs::copy(&main_path, &corrupt_path);
                set_private_mode(&corrupt_path);
            }
        }
    }

    if backup_path.is_file() {
        if let Ok(cfg) = read_config_file(&backup_path) {
            return Ok(Some(cfg));
        }
    }

    Ok(None)
}

#[tauri::command]
pub fn save_app_config(app: AppHandle, entries: BTreeMap<String, String>) -> Result<u64, String> {
    let dir = config_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create config directory: {}", e))?;

    let main_path = dir.join(CONFIG_FILENAME);
    let backup_path = dir.join(BACKUP_FILENAME);
    let tmp_path = dir.join(TEMP_FILENAME);

    // Preserve unknown top-level fields for forward/downgrade compatibility
    let extra = if main_path.is_file() {
        read_config_file(&main_path)
            .map(|c| c.extra)
            .unwrap_or_default()
    } else {
        serde_json::Map::new()
    };

    let updated_at = now_ms();
    let cfg = PersistedConfig {
        schema_version: default_schema_version(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        updated_at,
        entries,
        extra,
    };

    let serialized = serde_json::to_vec_pretty(&cfg)
        .map_err(|e| format!("Failed to serialize config: {}", e))?;

    {
        let mut f = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&tmp_path)
            .map_err(|e| format!("Failed to write temp config: {}", e))?;
        set_private_mode(&tmp_path);
        f.write_all(&serialized)
            .map_err(|e| format!("Failed to write temp config bytes: {}", e))?;
        f.sync_all()
            .map_err(|e| format!("Failed to sync temp config: {}", e))?;
    }

    if main_path.is_file() {
        if let Ok(_) = fs::copy(&main_path, &backup_path) {
            set_private_mode(&backup_path);
        }
    }

    if let Err(rename_err) = fs::rename(&tmp_path, &main_path) {
        #[cfg(target_os = "windows")]
        {
            let _ = fs::remove_file(&main_path);
            fs::rename(&tmp_path, &main_path)
                .map_err(|e| format!("Failed to replace config file: {} ({})", e, rename_err))?;
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("Failed to replace config file: {}", rename_err));
        }
    }
    set_private_mode(&main_path);

    Ok(updated_at)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
pub fn open_config_dir(app: AppHandle) -> Result<(), String> {
    let dir = config_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create config directory: {}", e))?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
