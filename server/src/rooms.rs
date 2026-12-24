use std::{collections::HashSet, sync::atomic::Ordering};

use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use chrono::Utc;
use serde_json::json;
use sqlx::FromRow;
use uuid::Uuid;

use crate::{
    auth::require_auth,
    models::{
        CreateRoomRequest, LeaderEntry, RoomInvitePublic, RoomMemberRequest, RoomPublic,
        StatsResponse, TopMemeEntry, WsEvent,
    },
    security::sanitize_text,
    AppState,
};

#[derive(FromRow)]
struct RoomRow {
    id: String,
    name: String,
    created_by: String,
    created_at: String,
}

#[derive(FromRow)]
struct RoomInviteQueryRow {
    id: String,
    room_id: String,
    room_name: String,
    invited_by: String,
    inviter_name: String,
    created_at: String,
}

#[derive(FromRow)]
struct TopMemeRow {
    id: String,
    hash: String,
    title: String,
    media_kind: String,
    has_thumb: i64,
    count: i64,
}

async fn load_room_members(state: &AppState, room_id: &str) -> Vec<String> {
    sqlx::query_as::<_, (String,)>(
        "SELECT user_id FROM room_members WHERE room_id = ? ORDER BY user_id ASC",
    )
    .bind(room_id)
    .fetch_all(&state.db)
    .await
    .map(|rows| rows.into_iter().map(|(id,)| id).collect())
    .unwrap_or_default()
}

pub async fn list_rooms(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let rows = match sqlx::query_as::<_, RoomRow>(
        "SELECT r.id, r.name, r.created_by, r.created_at
         FROM rooms r
         INNER JOIN room_members rm ON rm.room_id = r.id
         WHERE rm.user_id = ?
         ORDER BY r.created_at DESC",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await
    {
        Ok(r) => r,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Database error" })),
            )
        }
    };

    let mut rooms = Vec::with_capacity(rows.len());
    for row in rows {
        let member_ids = load_room_members(&state, &row.id).await;
        rooms.push(RoomPublic {
            id: row.id,
            name: row.name,
            created_by: row.created_by,
            member_ids,
            created_at: row.created_at,
        });
    }

    let invite_rows: Vec<RoomInviteQueryRow> = sqlx::query_as(
        "SELECT ri.id, ri.room_id, r.name AS room_name, ri.invited_by, u.display_name AS inviter_name, ri.created_at
         FROM room_invites ri
         INNER JOIN rooms r ON r.id = ri.room_id
         INNER JOIN users u ON u.id = ri.invited_by
         WHERE ri.invited_user_id = ?
         ORDER BY ri.created_at DESC",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let pending_invites: Vec<RoomInvitePublic> = invite_rows
        .into_iter()
        .map(|i| RoomInvitePublic {
            id: i.id,
            room_id: i.room_id,
            room_name: i.room_name,
            invited_by: i.invited_by,
            inviter_name: i.inviter_name,
            created_at: i.created_at,
        })
        .collect();

    (
        StatusCode::OK,
        Json(json!({ "rooms": rooms, "pending_invites": pending_invites })),
    )
}

pub async fn create_room(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateRoomRequest>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let name = sanitize_text(&req.name, 40);
    if name.len() < 2 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Squad name must be at least 2 characters" })),
        );
    }

    let room_id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();

    if sqlx::query("INSERT INTO rooms (id, name, created_by, created_at) VALUES (?, ?, ?, ?)")
        .bind(&room_id)
        .bind(&name)
        .bind(&user.id)
        .bind(&now)
        .execute(&state.db)
        .await
        .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to create squad" })),
        );
    }

    // Creator joins immediately; all other selected users receive invites!
    let _ = sqlx::query("INSERT OR IGNORE INTO room_members (room_id, user_id) VALUES (?, ?)")
        .bind(&room_id)
        .bind(&user.id)
        .execute(&state.db)
        .await;

    let mut invited = HashSet::new();
    if let Some(list) = req.member_ids {
        for uid in list {
            let trimmed = uid.trim();
            if !trimmed.is_empty() && trimmed != user.id {
                invited.insert(trimmed.to_string());
            }
        }
    }

    for uid in &invited {
        let exists: Option<(i64,)> = sqlx::query_as("SELECT 1 FROM users WHERE id = ?")
            .bind(uid)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
        if exists.is_some() {
            let inv_id = Uuid::new_v4().to_string();
            let _ = sqlx::query(
                "INSERT OR IGNORE INTO room_invites (id, room_id, invited_user_id, invited_by, created_at)
                 VALUES (?, ?, ?, ?, ?)",
            )
            .bind(&inv_id)
            .bind(&room_id)
            .bind(uid)
            .bind(&user.id)
            .bind(&now)
            .execute(&state.db)
            .await;
        }
    }

    let member_ids = load_room_members(&state, &room_id).await;
    let room = RoomPublic {
        id: room_id,
        name,
        created_by: user.id,
        member_ids,
        created_at: now,
    };

    state.hub.broadcast_global(&WsEvent::RoomsUpdated).await;

    (StatusCode::CREATED, Json(json!({ "room": room })))
}

pub async fn add_room_member(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(room_id): Path<String>,
    Json(req): Json<RoomMemberRequest>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let room: Option<RoomRow> = sqlx::query_as(
        "SELECT id, name, created_by, created_at FROM rooms WHERE id = ?",
    )
    .bind(&room_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let Some(room) = room else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Squad not found" })),
        );
    };

    if room.created_by != user.id && user.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Only squad creator or admin can invite members" })),
        );
    }

    let target_exists: Option<(i64,)> = sqlx::query_as("SELECT 1 FROM users WHERE id = ?")
        .bind(&req.user_id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();
    if target_exists.is_none() {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "User not found" })),
        );
    }

    let already_member: Option<(i64,)> =
        sqlx::query_as("SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?")
            .bind(&room_id)
            .bind(&req.user_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();

    if already_member.is_none() {
        let inv_id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let _ = sqlx::query(
            "INSERT OR IGNORE INTO room_invites (id, room_id, invited_user_id, invited_by, created_at)
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(&inv_id)
        .bind(&room_id)
        .bind(&req.user_id)
        .bind(&user.id)
        .bind(&now)
        .execute(&state.db)
        .await;
        state.hub.broadcast_global(&WsEvent::RoomsUpdated).await;
    }

    let member_ids = load_room_members(&state, &room_id).await;
    (
        StatusCode::OK,
        Json(json!({
            "invited": already_member.is_none(),
            "room": RoomPublic {
                id: room.id,
                name: room.name,
                created_by: room.created_by,
                member_ids,
                created_at: room.created_at,
            }
        })),
    )
}

pub async fn accept_room_invite(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(invite_id): Path<String>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let inv: Option<(String, String)> = sqlx::query_as(
        "SELECT room_id, invited_user_id FROM room_invites WHERE id = ?",
    )
    .bind(&invite_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let Some((room_id, invited_uid)) = inv else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Invite not found" })),
        );
    };

    if invited_uid != user.id {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "This invite is not for you" })),
        );
    }

    let _ = sqlx::query("INSERT OR IGNORE INTO room_members (room_id, user_id) VALUES (?, ?)")
        .bind(&room_id)
        .bind(&user.id)
        .execute(&state.db)
        .await;
    let _ = sqlx::query("DELETE FROM room_invites WHERE id = ?")
        .bind(&invite_id)
        .execute(&state.db)
        .await;

    state.hub.broadcast_global(&WsEvent::RoomsUpdated).await;
    (StatusCode::OK, Json(json!({ "ok": true, "room_id": room_id })))
}

pub async fn decline_room_invite(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(invite_id): Path<String>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let inv: Option<(String,)> = sqlx::query_as(
        "SELECT invited_user_id FROM room_invites WHERE id = ?",
    )
    .bind(&invite_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let Some((invited_uid,)) = inv else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Invite not found" })),
        );
    };

    if invited_uid != user.id {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "This invite is not for you" })),
        );
    }

    let _ = sqlx::query("DELETE FROM room_invites WHERE id = ?")
        .bind(&invite_id)
        .execute(&state.db)
        .await;

    state.hub.broadcast_global(&WsEvent::RoomsUpdated).await;
    (StatusCode::OK, Json(json!({ "ok": true })))
}

pub async fn leave_room(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(room_id): Path<String>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let _ = sqlx::query("DELETE FROM room_members WHERE room_id = ? AND user_id = ?")
        .bind(&room_id)
        .bind(&user.id)
        .execute(&state.db)
        .await;

    let remaining: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM room_members WHERE room_id = ?")
        .bind(&room_id)
        .fetch_one(&state.db)
        .await
        .unwrap_or((0,));
    if remaining.0 == 0 {
        let _ = sqlx::query("DELETE FROM rooms WHERE id = ?")
            .bind(&room_id)
            .execute(&state.db)
            .await;
    }

    state.hub.broadcast_global(&WsEvent::RoomsUpdated).await;
    (StatusCode::OK, Json(json!({ "ok": true })))
}

pub async fn remove_room_member(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((room_id, user_id)): Path<(String, String)>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let room: Option<RoomRow> = sqlx::query_as(
        "SELECT id, name, created_by, created_at FROM rooms WHERE id = ?",
    )
    .bind(&room_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let Some(room) = room else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Squad not found" })),
        );
    };

    if room.created_by != user.id && user.is_admin == 0 && user_id != user.id {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Not allowed to remove this member" })),
        );
    }

    let _ = sqlx::query("DELETE FROM room_members WHERE room_id = ? AND user_id = ?")
        .bind(&room_id)
        .bind(&user_id)
        .execute(&state.db)
        .await;

    state.hub.broadcast_global(&WsEvent::RoomsUpdated).await;

    let member_ids = load_room_members(&state, &room_id).await;
    (
        StatusCode::OK,
        Json(json!({
            "room": RoomPublic {
                id: room.id,
                name: room.name,
                created_by: room.created_by,
                member_ids,
                created_at: room.created_at,
            }
        })),
    )
}

pub async fn delete_room(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(room_id): Path<String>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let room: Option<RoomRow> = sqlx::query_as(
        "SELECT id, name, created_by, created_at FROM rooms WHERE id = ?",
    )
    .bind(&room_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let Some(room) = room else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Squad not found" })),
        );
    };

    if room.created_by != user.id && user.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Only squad creator or admin can delete" })),
        );
    }

    let _ = sqlx::query("DELETE FROM rooms WHERE id = ?")
        .bind(&room_id)
        .execute(&state.db)
        .await;

    state.hub.broadcast_global(&WsEvent::RoomsUpdated).await;

    (StatusCode::OK, Json(json!({ "ok": true })))
}

pub async fn get_stats(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    let (_token, _user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let (total_memes, total_bytes): (i64, i64) =
        sqlx::query_as("SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM memes")
            .fetch_one(&state.db)
            .await
            .unwrap_or((0, 0));

    let (total_deliveries,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM deliveries")
        .fetch_one(&state.db)
        .await
        .unwrap_or((0,));

    let top_snipers: Vec<LeaderEntry> = sqlx::query_as(
        "SELECT u.id, u.display_name AS name, COUNT(d.id) AS count
         FROM deliveries d
         INNER JOIN users u ON u.id = d.sender_id
         GROUP BY u.id
         ORDER BY count DESC
         LIMIT 8",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let top_targets: Vec<LeaderEntry> = sqlx::query_as(
        "SELECT u.id, u.display_name AS name, COUNT(d.id) AS count
         FROM deliveries d
         INNER JOIN users u ON u.id = d.target_user_id
         WHERE d.target_user_id IS NOT NULL
         GROUP BY u.id
         ORDER BY count DESC
         LIMIT 8",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let top_meme_rows: Vec<TopMemeRow> = sqlx::query_as(
        "SELECT m.id, m.hash, m.title, m.media_kind, m.has_thumb, COUNT(d.id) AS count
         FROM deliveries d
         INNER JOIN memes m ON m.id = d.meme_id
         GROUP BY m.id
         ORDER BY count DESC
         LIMIT 8",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let top_memes = top_meme_rows
        .into_iter()
        .map(|r| TopMemeEntry {
            id: r.id,
            title: r.title,
            media_kind: r.media_kind,
            media_url: format!("/api/media/{}", r.hash),
            thumb_url: if r.has_thumb != 0 {
                Some(format!("/api/media/{}/thumb", r.hash))
            } else {
                None
            },
            count: r.count,
        })
        .collect();

    (
        StatusCode::OK,
        Json(json!(StatsResponse {
            total_memes,
            total_deliveries,
            total_bytes,
            max_total_storage_bytes: state.max_total_storage_bytes.load(Ordering::Relaxed),
            top_snipers,
            top_targets,
            top_memes,
        })),
    )
}
