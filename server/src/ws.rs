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

use crate::{auth::get_user_by_token, models::WsEvent, AppState};

struct WsConn {
    id: String,
    is_desktop: bool,
    tx: mpsc::UnboundedSender<String>,
}

type ConnMap = HashMap<String, Vec<WsConn>>;

#[derive(Clone, Default)]
pub struct WsHub {
    connections: Arc<RwLock<ConnMap>>,
    dnd_users: Arc<RwLock<HashSet<String>>>,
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

    pub async fn dnd_user_ids(&self) -> Vec<String> {
        let set = self.dnd_users.read().await;
        let mut ids: Vec<String> = set.iter().cloned().collect();
        ids.sort();
        ids
    }

    pub async fn register(&self, user_id: &str, is_desktop: bool) -> (String, mpsc::UnboundedReceiver<String>) {
        let conn_id = Uuid::new_v4().to_string();
        let (tx, rx) = mpsc::unbounded_channel();
        {
            let mut map = self.connections.write().await;
            let list = map.entry(user_id.to_string()).or_default();
            while list.len() >= 6 {
                let evict_idx = list
                    .iter()
                    .position(|c| !c.is_desktop)
                    .unwrap_or(0);
                list.remove(evict_idx);
            }
            list.push(WsConn {
                id: conn_id.clone(),
                is_desktop,
                tx,
            });
        }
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
            .filter(|(_, conns)| conns.iter().any(|c| c.is_desktop))
            .map(|(uid, _)| uid.clone())
            .collect();
        ids.sort();
        ids
    }

    pub async fn is_online(&self, user_id: &str) -> bool {
        let map = self.connections.read().await;
        map.get(user_id)
            .map(|conns| conns.iter().any(|c| c.is_desktop))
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
        let Ok(payload) = serde_json::to_string(event) else {
            return 0;
        };
        let map = self.connections.read().await;
        let Some(conns) = map.get(user_id) else {
            return 0;
        };
        let mut delivered = 0usize;
        for conn in conns {
            if conn.tx.send(payload.clone()).is_ok() && conn.is_desktop {
                delivered += 1;
            }
        }
        delivered
    }

    pub async fn broadcast_raw(
        &self,
        payload: &str,
        exclude_user_ids: &HashSet<String>,
        skip_dnd: bool,
    ) -> usize {
        let dnd = self.dnd_users.read().await;
        let map = self.connections.read().await;
        let mut delivered_users = 0usize;
        for (uid, conns) in map.iter() {
            if exclude_user_ids.contains(uid) {
                continue;
            }
            if skip_dnd && dnd.contains(uid) {
                continue;
            }
            let mut any_desktop = false;
            for conn in conns {
                if conn.tx.send(payload.to_string()).is_ok() && conn.is_desktop {
                    any_desktop = true;
                }
            }
            if any_desktop {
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
}

pub async fn ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
    Query(query): Query<WsQuery>,
) -> impl IntoResponse {
    let Some(token) = query.token.filter(|t| !t.trim().is_empty()) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Missing token query param" })),
        )
            .into_response();
    };

    let is_desktop = query.client.as_deref() == Some("desktop");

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
        .on_upgrade(move |socket| handle_socket(socket, state, user.id, is_desktop))
        .into_response()
}

async fn handle_socket(socket: WebSocket, state: AppState, user_id: String, is_desktop: bool) {
    let (conn_id, mut rx) = state.hub.register(&user_id, is_desktop).await;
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
