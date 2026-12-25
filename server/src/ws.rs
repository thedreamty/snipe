use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
};

use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Query, State,
    },
    http::StatusCode,
    response::IntoResponse,
    Json,
};
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::json;
use tokio::sync::{mpsc, RwLock};
use uuid::Uuid;

use crate::{
    auth::get_user_by_token,
    models::{ConnectedDevice, WsEvent},
    security::sanitize_text,
    AppState,
};

struct WsConn {
    id: String,
    device_id: String,
    device_name: String,
    platform: String,
    can_receive: bool,
    tx: mpsc::UnboundedSender<String>,
}

type ConnMap = HashMap<String, Vec<WsConn>>;

#[derive(Clone, Default)]
pub struct WsHub {
    connections: Arc<RwLock<ConnMap>>,
    dnd_users: Arc<RwLock<HashSet<String>>>,
    muted_devices: Arc<RwLock<HashMap<String, HashSet<String>>>>,
}

fn collect_user_devices(
    conns: &[WsConn],
    muted_set: Option<&HashSet<String>>,
) -> Vec<ConnectedDevice> {
    let mut by_id: HashMap<String, ConnectedDevice> = HashMap::new();
    for conn in conns {
        let muted = muted_set
            .map(|s| s.contains(&conn.device_id))
            .unwrap_or(false);
        by_id
            .entry(conn.device_id.clone())
            .and_modify(|existing| {
                if !existing.can_receive && conn.can_receive {
                    existing.can_receive = true;
                    existing.name = conn.device_name.clone();
                    existing.platform = conn.platform.clone();
                }
            })
            .or_insert_with(|| ConnectedDevice {
                device_id: conn.device_id.clone(),
                name: conn.device_name.clone(),
                platform: conn.platform.clone(),
                can_receive: conn.can_receive,
                muted,
            });
    }
    let mut list: Vec<ConnectedDevice> = by_id.into_values().collect();
    list.sort_by(|a, b| {
        b.can_receive
            .cmp(&a.can_receive)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    list
}

fn user_is_effectively_dnd(
    uid: &str,
    conns: &[WsConn],
    dnd_users: &HashSet<String>,
    muted_map: &HashMap<String, HashSet<String>>,
) -> bool {
    if dnd_users.contains(uid) {
        return true;
    }
    let mut any_receiver = false;
    let muted_set = muted_map.get(uid);
    for c in conns {
        if c.can_receive {
            any_receiver = true;
            let is_muted = muted_set.map(|s| s.contains(&c.device_id)).unwrap_or(false);
            if !is_muted {
                return false;
            }
        }
    }
    any_receiver
}

impl WsHub {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn seed_dnd(&self, ids: Vec<String>) {
        let mut set = self.dnd_users.write().await;
        set.clear();
        for id in ids {
            set.insert(id);
        }
    }

    pub async fn set_dnd(&self, user_id: &str, enabled: bool) {
        {
            let mut set = self.dnd_users.write().await;
            if enabled {
                set.insert(user_id.to_string());
            } else {
                set.remove(user_id);
            }
        }
        self.broadcast_presence().await;
    }

    pub async fn is_dnd(&self, user_id: &str) -> bool {
        let set = self.dnd_users.read().await;
        set.contains(user_id)
    }

    pub async fn is_effectively_dnd(&self, user_id: &str) -> bool {
        let dnd = self.dnd_users.read().await;
        if dnd.contains(user_id) {
            return true;
        }
        let muted_map = self.muted_devices.read().await;
        let map = self.connections.read().await;
        match map.get(user_id) {
            Some(conns) => user_is_effectively_dnd(user_id, conns, &dnd, &muted_map),
            None => false,
        }
    }

    pub async fn dnd_user_ids(&self) -> Vec<String> {
        let dnd = self.dnd_users.read().await;
        let muted_map = self.muted_devices.read().await;
        let map = self.connections.read().await;
        let mut ids: HashSet<String> = dnd.iter().cloned().collect();
        for (uid, conns) in map.iter() {
            if user_is_effectively_dnd(uid, conns, &dnd, &muted_map) {
                ids.insert(uid.clone());
            }
        }
        let mut sorted: Vec<String> = ids.into_iter().collect();
        sorted.sort();
        sorted
    }

    pub async fn list_user_devices(&self, user_id: &str) -> Vec<ConnectedDevice> {
        let muted_map = self.muted_devices.read().await;
        let map = self.connections.read().await;
        match map.get(user_id) {
            Some(conns) => collect_user_devices(conns, muted_map.get(user_id)),
            None => Vec::new(),
        }
    }

    pub async fn notify_user_devices(&self, user_id: &str) {
        let devices = self.list_user_devices(user_id).await;
        let event = WsEvent::DevicesUpdated { devices };
        let Ok(payload) = serde_json::to_string(&event) else {
            return;
        };
        let map = self.connections.read().await;
        if let Some(conns) = map.get(user_id) {
            for conn in conns {
                let _ = conn.tx.send(payload.clone());
            }
        }
    }

    pub async fn set_device_muted(
        &self,
        user_id: &str,
        device_id: &str,
        muted: bool,
    ) -> Vec<ConnectedDevice> {
        {
            let mut muted_map = self.muted_devices.write().await;
            let entry = muted_map.entry(user_id.to_string()).or_default();
            if muted {
                entry.insert(device_id.to_string());
            } else {
                entry.remove(device_id);
                if entry.is_empty() {
                    muted_map.remove(user_id);
                }
            }
        }
        self.notify_user_devices(user_id).await;
        self.broadcast_presence().await;
        self.list_user_devices(user_id).await
    }

    pub async fn register(
        &self,
        user_id: &str,
        device_id: String,
        device_name: String,
        platform: String,
        can_receive: bool,
    ) -> (String, mpsc::UnboundedReceiver<String>) {
        let conn_id = Uuid::new_v4().to_string();
        let (tx, rx) = mpsc::unbounded_channel();
        {
            let mut map = self.connections.write().await;
            let list = map.entry(user_id.to_string()).or_default();
            while list.len() >= 8 {
                let evict_idx = list.iter().position(|c| !c.can_receive).unwrap_or(0);
                list.remove(evict_idx);
            }
            list.push(WsConn {
                id: conn_id.clone(),
                device_id,
                device_name,
                platform,
                can_receive,
                tx,
            });
        }
        self.notify_user_devices(user_id).await;
        self.broadcast_presence().await;
        (conn_id, rx)
    }

    pub async fn unregister(&self, user_id: &str, conn_id: &str) {
        {
            let mut map = self.connections.write().await;
            if let Some(list) = map.get_mut(user_id) {
                list.retain(|c| c.id != conn_id);
                if list.is_empty() {
                    map.remove(user_id);
                }
            }
        }
        self.notify_user_devices(user_id).await;
        self.broadcast_presence().await;
    }

    pub async fn disconnect_user(&self, user_id: &str) {
        {
            let mut map = self.connections.write().await;
            map.remove(user_id);
        }
        self.broadcast_presence().await;
    }

    pub async fn online_user_ids(&self) -> Vec<String> {
        let map = self.connections.read().await;
        let mut ids: Vec<String> = map
            .iter()
            .filter(|(_, conns)| conns.iter().any(|c| c.can_receive))
            .map(|(uid, _)| uid.clone())
            .collect();
        ids.sort();
        ids
    }

    pub async fn is_online(&self, user_id: &str) -> bool {
        let map = self.connections.read().await;
        map.get(user_id)
            .map(|conns| conns.iter().any(|c| c.can_receive))
            .unwrap_or(false)
    }

    pub async fn broadcast_presence(&self) {
        let online_user_ids = self.online_user_ids().await;
        let dnd_user_ids = self.dnd_user_ids().await;
        let event = WsEvent::Presence {
            online_user_ids,
            dnd_user_ids,
        };
        let Ok(payload) = serde_json::to_string(&event) else {
            return;
        };
        let empty = HashSet::new();
        self.broadcast_raw(&payload, &empty, false).await;
    }

    pub async fn broadcast_global(&self, event: &WsEvent) {
        let Ok(payload) = serde_json::to_string(event) else {
            return;
        };
        let empty = HashSet::new();
        self.broadcast_raw(&payload, &empty, false).await;
    }

    pub async fn send_to_user(&self, user_id: &str, event: &WsEvent) -> usize {
        self.send_snipe_to_user(user_id, event, true).await
    }

    pub async fn send_snipe_to_user(
        &self,
        user_id: &str,
        event: &WsEvent,
        ignore_mute: bool,
    ) -> usize {
        let Ok(payload) = serde_json::to_string(event) else {
            return 0;
        };
        let muted_map = self.muted_devices.read().await;
        let muted_set = muted_map.get(user_id);
        let map = self.connections.read().await;
        let Some(conns) = map.get(user_id) else {
            return 0;
        };
        let mut any_receiver = false;
        for conn in conns {
            let is_muted = !ignore_mute
                && muted_set.map(|s| s.contains(&conn.device_id)).unwrap_or(false);
            if is_muted {
                continue;
            }
            if conn.tx.send(payload.clone()).is_ok() && conn.can_receive {
                any_receiver = true;
            }
        }
        usize::from(any_receiver)
    }

    pub async fn broadcast_raw(
        &self,
        payload: &str,
        exclude_user_ids: &HashSet<String>,
        skip_dnd: bool,
    ) -> usize {
        let dnd = self.dnd_users.read().await;
        let muted_map = self.muted_devices.read().await;
        let map = self.connections.read().await;
        let mut delivered_users = 0usize;
        for (uid, conns) in map.iter() {
            if exclude_user_ids.contains(uid) {
                continue;
            }
            if skip_dnd && dnd.contains(uid) {
                continue;
            }
            let muted_set = muted_map.get(uid);
            let mut any_receiver = false;
            for conn in conns {
                if skip_dnd
                    && muted_set.map(|s| s.contains(&conn.device_id)).unwrap_or(false)
                {
                    continue;
                }
                if conn.tx.send(payload.to_string()).is_ok() && conn.can_receive {
                    any_receiver = true;
                }
            }
            if any_receiver {
                delivered_users += 1;
            }
        }
        delivered_users
    }

    pub async fn broadcast_event_filtered(
        &self,
        event: &WsEvent,
        exclude_user_ids: &HashSet<String>,
        skip_dnd: bool,
    ) -> usize {
        let Ok(payload) = serde_json::to_string(event) else {
            return 0;
        };
        self.broadcast_raw(&payload, exclude_user_ids, skip_dnd)
            .await
    }
}

#[derive(Debug, Deserialize)]
pub struct WsQuery {
    pub token: Option<String>,
    pub client: Option<String>,
    pub device_id: Option<String>,
    pub device_name: Option<String>,
    pub platform: Option<String>,
}

fn normalize_platform(raw: Option<&str>, can_receive: bool) -> String {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("windows") | Some("win") => "windows".to_string(),
        Some("linux") => "linux".to_string(),
        Some("android") => "android".to_string(),
        Some("macos") | Some("mac") => "macos".to_string(),
        Some("ios") => "ios".to_string(),
        Some("web") => "web".to_string(),
        _ => {
            if can_receive {
                "windows".to_string()
            } else {
                "web".to_string()
            }
        }
    }
}

fn default_device_name(platform: &str) -> &'static str {
    match platform {
        "windows" => "Windows PC",
        "linux" => "Linux PC",
        "android" => "Android",
        "macos" => "Mac",
        "ios" => "iPhone",
        _ => "Browser",
    }
}

pub async fn ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Query(query): Query<WsQuery>,
) -> impl IntoResponse {
    let Some(token) = query.token.filter(|t| !t.trim().is_empty()) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Missing token query param" })),
        )
            .into_response();
    };

    let can_receive = match query.client.as_deref() {
        Some("desktop") | Some("mobile") => true,
        Some("web") | Some("remote") => false,
        _ => headers
            .get(axum::http::header::ORIGIN)
            .and_then(|v| v.to_str().ok())
            .map(|o| {
                o.starts_with("http://tauri.localhost")
                    || o.starts_with("https://tauri.localhost")
                    || o.starts_with("tauri://")
            })
            .unwrap_or(false),
    };

    let platform = normalize_platform(query.platform.as_deref(), can_receive);
    let device_id = query
        .device_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(64).collect::<String>())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let device_name = {
        let cleaned = sanitize_text(query.device_name.as_deref().unwrap_or(""), 48);
        if cleaned.is_empty() {
            default_device_name(&platform).to_string()
        } else {
            cleaned
        }
    };

    let user = match get_user_by_token(&state.db, &token).await {
        Ok(Some(u)) => u,
        _ => {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({ "error": "Invalid token" })),
            )
                .into_response()
        }
    };

    ws.max_message_size(16 * 1024)
        .on_upgrade(move |socket| {
            handle_socket(
                socket,
                state,
                user.id,
                device_id,
                device_name,
                platform,
                can_receive,
            )
        })
        .into_response()
}

async fn handle_socket(
    socket: WebSocket,
    state: AppState,
    user_id: String,
    device_id: String,
    device_name: String,
    platform: String,
    can_receive: bool,
) {
    let (conn_id, mut rx) = state
        .hub
        .register(&user_id, device_id, device_name, platform, can_receive)
        .await;
    let (mut sender, mut receiver) = socket.split();

    let mut send_task = tokio::spawn(async move {
        let period = std::time::Duration::from_secs(25);
        let mut ping_interval =
            tokio::time::interval_at(tokio::time::Instant::now() + period, period);
        loop {
            tokio::select! {
                maybe_msg = rx.recv() => {
                    match maybe_msg {
                        Some(msg) => {
                            if sender.send(Message::Text(msg.into())).await.is_err() {
                                break;
                            }
                        }
                        None => break,
                    }
                }
                _ = ping_interval.tick() => {
                    if sender.send(Message::Ping(Vec::new().into())).await.is_err() {
                        break;
                    }
                }
            }
        }
    });

    let mut recv_task = tokio::spawn(async move {
        while let Some(Ok(msg)) = receiver.next().await {
            if matches!(msg, Message::Close(_)) {
                break;
            }
        }
    });

    tokio::select! {
        _ = &mut send_task => {
            recv_task.abort();
        }
        _ = &mut recv_task => {
            send_task.abort();
        }
    }

    state.hub.unregister(&user_id, &conn_id).await;
}
