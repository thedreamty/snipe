use std::{
    collections::HashSet,
    net::{Ipv4Addr, SocketAddr},
    path::PathBuf,
    sync::Arc,
};

use serde::Serialize;
use snipe_server::{EmbeddedServerHandle, ServerConfig, StaticAssetFn};
use tauri::{AppHandle, Manager, State};
use tokio::sync::Mutex;

const DEFAULT_PORT: u16 = 8090;
const DEFAULT_MAX_UPLOAD_MB: usize = 25;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostAddress {
    pub label: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalHostStatus {
    pub running: bool,
    pub port: u16,
    pub local_url: String,
    pub addresses: Vec<HostAddress>,
    pub bootstrap_invite: Option<String>,
    pub data_dir: String,
}

pub struct RunningHost {
    pub handle: EmbeddedServerHandle,
    pub port: u16,
    pub data_dir: PathBuf,
}

#[derive(Default)]
pub struct LocalHostState(pub Mutex<Option<RunningHost>>);

fn default_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(base.join("server_data"))
}

fn classify_ipv4(ip: Ipv4Addr) -> Option<&'static str> {
    let o = ip.octets();
    if ip.is_loopback() || ip.is_link_local() || ip.is_unspecified() || ip.is_multicast() {
        return None;
    }
    // Skip proxy/benchmark fake-IP range 198.18.0.0/15
    if o[0] == 198 && (o[1] == 18 || o[1] == 19) {
        return None;
    }
    if o[0] == 26 {
        return Some("Radmin VPN");
    }
    if o[0] == 100 && (64..=127).contains(&o[1]) {
        return Some("Tailscale / VPN");
    }
    if ip.is_private() {
        return Some("LAN");
    }
    Some("Network")
}

fn collect_addresses(port: u16) -> Vec<HostAddress> {
    let mut out = vec![HostAddress {
        label: "This PC".to_string(),
        url: format!("http://127.0.0.1:{}", port),
    }];
    let mut seen = HashSet::new();
    seen.insert(Ipv4Addr::new(127, 0, 0, 1));

    #[cfg(target_os = "windows")]
    {
        use std::net::{IpAddr, ToSocketAddrs};
        if let Ok(hostname) = std::env::var("COMPUTERNAME") {
            let query = format!("{}:{}", hostname.trim(), port);
            if let Ok(addrs) = query.to_socket_addrs() {
                let mut extras: Vec<(u8, String, Ipv4Addr)> = Vec::new();
                for addr in addrs {
                    if let IpAddr::V4(v4) = addr.ip() {
                        if !seen.insert(v4) {
                            continue;
                        }
                        if let Some(label) = classify_ipv4(v4) {
                            let prio = match label {
                                "Tailscale / VPN" => 0,
                                "Radmin VPN" => 1,
                                "LAN" => 2,
                                _ => 3,
                            };
                            extras.push((prio, label.to_string(), v4));
                        }
                    }
                }
                extras.sort_by_key(|(prio, _, ip)| (*prio, ip.octets()));
                for (_, label, ip) in extras {
                    out.push(HostAddress {
                        label,
                        url: format!("http://{}:{}", ip, port),
                    });
                }
            }
        }
    }

    #[cfg(target_os = "linux")]
    {
        let mut extras: Vec<(u8, String, Ipv4Addr)> = Vec::new();
        if let Ok(output) = std::process::Command::new("ip")
            .args(["-4", "-o", "addr", "show", "scope", "global"])
            .output()
        {
            if output.status.success() {
                let text = String::from_utf8_lossy(&output.stdout);
                for line in text.lines() {
                    let parts: Vec<&str> = line.split_whitespace().collect();
                    if let Some(pos) = parts.iter().position(|p| *p == "inet") {
                        if let Some(cidr) = parts.get(pos + 1) {
                            if let Some(ip_str) = cidr.split('/').next() {
                                if let Ok(v4) = ip_str.parse::<Ipv4Addr>() {
                                    if !seen.insert(v4) {
                                        continue;
                                    }
                                    if let Some(label) = classify_ipv4(v4) {
                                        let prio = match label {
                                            "Tailscale / VPN" => 0,
                                            "Radmin VPN" => 1,
                                            "LAN" => 2,
                                            _ => 3,
                                        };
                                        extras.push((prio, label.to_string(), v4));
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        if extras.is_empty() {
            if let Ok(sock) = std::net::UdpSocket::bind("0.0.0.0:0") {
                if sock.connect("1.1.1.1:80").is_ok() {
                    if let Ok(SocketAddr::V4(local)) = sock.local_addr() {
                        let v4 = *local.ip();
                        if seen.insert(v4) {
                            if let Some(label) = classify_ipv4(v4) {
                                extras.push((2, label.to_string(), v4));
                            }
                        }
                    }
                }
            }
        }
        extras.sort_by_key(|(prio, _, ip)| (*prio, ip.octets()));
        for (_, label, ip) in extras {
            out.push(HostAddress {
                label,
                url: format!("http://{}:{}", ip, port),
            });
        }
    }

    out
}

fn build_status(
    running: bool,
    port: u16,
    bootstrap_invite: Option<String>,
    data_dir: &PathBuf,
) -> LocalHostStatus {
    LocalHostStatus {
        running,
        port,
        local_url: format!("http://127.0.0.1:{}", port),
        addresses: collect_addresses(port),
        bootstrap_invite,
        data_dir: data_dir.to_string_lossy().to_string(),
    }
}

fn build_asset_fallback(app: AppHandle) -> StaticAssetFn {
    Arc::new(move |rel_path: &str| {
        let resolver = app.asset_resolver();
        let asset = resolver
            .get(rel_path.to_string())
            .or_else(|| resolver.get("index.html".to_string()))?;
        Some((asset.bytes, asset.mime_type))
    })
}

#[tauri::command]
pub async fn get_local_host_status(
    app: AppHandle,
    state: State<'_, LocalHostState>,
) -> Result<LocalHostStatus, String> {
    let guard = state.0.lock().await;
    if let Some(ref r) = *guard {
        Ok(build_status(
            true,
            r.port,
            r.handle.bootstrap_invite.clone(),
            &r.data_dir,
        ))
    } else {
        let data_dir = default_data_dir(&app)?;
        Ok(build_status(false, DEFAULT_PORT, None, &data_dir))
    }
}

#[tauri::command]
pub async fn start_local_host(
    app: AppHandle,
    state: State<'_, LocalHostState>,
    port: Option<u16>,
    max_upload_mb: Option<usize>,
) -> Result<LocalHostStatus, String> {
    let mut guard = state.0.lock().await;
    if let Some(ref r) = *guard {
        return Ok(build_status(
            true,
            r.port,
            r.handle.bootstrap_invite.clone(),
            &r.data_dir,
        ));
    }

    let chosen_port = port.unwrap_or(DEFAULT_PORT);
    if chosen_port < 1024 {
        return Err("Port must be between 1024 and 65535".to_string());
    }
    let chosen_upload = max_upload_mb.unwrap_or(DEFAULT_MAX_UPLOAD_MB).clamp(5, 100);
    let data_dir = default_data_dir(&app)?;
    std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;

    let addr = SocketAddr::from(([0, 0, 0, 0], chosen_port));
    let handle = snipe_server::start_embedded(ServerConfig {
        addr,
        data_dir: data_dir.clone(),
        static_dir: None,
        static_fallback: Some(build_asset_fallback(app.clone())),
        max_upload_mb: chosen_upload,
        max_total_storage_mb: 8192,
        allowed_origins: Vec::new(),
    })
    .await?;

    let actual_port = handle.addr.port();
    let status = build_status(
        true,
        actual_port,
        handle.bootstrap_invite.clone(),
        &data_dir,
    );
    *guard = Some(RunningHost {
        handle,
        port: actual_port,
        data_dir,
    });
    Ok(status)
}

#[tauri::command]
pub async fn stop_local_host(
    app: AppHandle,
    state: State<'_, LocalHostState>,
) -> Result<LocalHostStatus, String> {
    let running = {
        let mut guard = state.0.lock().await;
        guard.take()
    };
    if let Some(r) = running {
        let port = r.port;
        let data_dir = r.data_dir;
        r.handle.stop().await;
        Ok(build_status(false, port, None, &data_dir))
    } else {
        let data_dir = default_data_dir(&app)?;
        Ok(build_status(false, DEFAULT_PORT, None, &data_dir))
    }
}

#[tauri::command]
pub fn open_local_host_data_dir(app: AppHandle) -> Result<(), String> {
    let data_dir = default_data_dir(&app)?;
    std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(&data_dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&data_dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub async fn shutdown_local_host(app: &AppHandle) {
    let state = app.state::<LocalHostState>();
    let running = {
        let mut guard = state.0.lock().await;
        guard.take()
    };
    if let Some(r) = running {
        r.handle.stop().await;
    }
}

pub fn shutdown_local_host_blocking(app: &AppHandle) {
    let state = app.state::<LocalHostState>();
    let running = tauri::async_runtime::block_on(async {
        let mut guard = state.0.lock().await;
        guard.take()
    });
    if let Some(r) = running {
        tauri::async_runtime::block_on(r.handle.stop());
    }
}
