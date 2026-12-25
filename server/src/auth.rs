use std::{net::SocketAddr, sync::atomic::Ordering, time::Duration};

use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use axum::{
    extract::{ConnectInfo, Json, Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
};
use chrono::Utc;
use rand::RngCore;
use serde_json::json;
use sqlx::SqlitePool;
use uuid::Uuid;

use crate::{
    db::generate_invite_code,
    models::{
        AdminSettingsResponse, AdminUpdateSettingsRequest, AdminUpdateUserRequest,
        BlockUserRequest, ChangePasswordRequest, InviteRow, LoginRequest, RegisterRequest,
        SetBlocksRequest, SetDeviceMuteReq, SetDndRequest, UpdateProfileRequest, UserRow,
        WsEvent,
    },
    security::{extract_client_ip, sanitize_text},
    AppState,
};

pub fn extract_bearer_token(headers: &HeaderMap) -> Option<String> {
    let value = headers.get(axum::http::header::AUTHORIZATION)?.to_str().ok()?;
    let token = value.strip_prefix("Bearer ").or_else(|| value.strip_prefix("bearer "))?;
    let trimmed = token.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn hash_session_token(raw_token: &str) -> String {
    blake3::hash(raw_token.as_bytes()).to_hex().to_string()
}

pub async fn get_user_by_token(pool: &SqlitePool, token: &str) -> Result<Option<UserRow>, sqlx::Error> {
    let hashed = hash_session_token(token);
    let row: Option<(String, String, String, String, i64, i64, String, String, Option<String>)> =
        sqlx::query_as(
            "SELECT u.id, u.username, u.display_name, u.password_hash, u.is_admin, u.dnd, u.created_at, s.token, s.expires_at
             FROM sessions s
             INNER JOIN users u ON u.id = s.user_id
             WHERE s.token = ? OR s.token = ?",
        )
        .bind(&hashed)
        .bind(token)
        .fetch_optional(pool)
        .await?;

    let Some((id, username, display_name, password_hash, is_admin, dnd, created_at, stored_token, expires_at)) = row else {
        return Ok(None);
    };

    if let Some(exp_str) = expires_at {
        if let Ok(exp) = chrono::DateTime::parse_from_rfc3339(&exp_str) {
            if exp.with_timezone(&Utc) < Utc::now() {
                let _ = sqlx::query("DELETE FROM sessions WHERE token = ?")
                    .bind(&stored_token)
                    .execute(pool)
                    .await;
                return Ok(None);
            }
        }
    }

    Ok(Some(UserRow {
        id,
        username,
        display_name,
        password_hash,
        is_admin,
        dnd,
        created_at,
    }))
}

pub async fn require_auth(state: &AppState, headers: &HeaderMap) -> Result<(String, UserRow), (StatusCode, Json<serde_json::Value>)> {
    let token = extract_bearer_token(headers).ok_or_else(|| {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Missing authorization token" })),
        )
    })?;

    let user = get_user_by_token(&state.db, &token)
        .await
        .map_err(|_| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Database error" })),
            )
        })?
        .ok_or_else(|| {
            (
                StatusCode::UNAUTHORIZED,
                Json(json!({ "error": "Invalid or expired token" })),
            )
        })?;

    Ok((token, user))
}

fn generate_session_token() -> String {
    let mut bytes = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    hex::encode(bytes)
}

fn hash_password(password: &str) -> Result<String, String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| e.to_string())
}

const DUMMY_PASSWORD_HASH: &str =
    "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$RdescudvJCsgt3ub+b+dWRWJTmaaJObG";

fn verify_password(password: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

pub async fn setup_status(State(state): State<AppState>) -> impl IntoResponse {
    let user_count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users")
        .fetch_one(&state.db)
        .await
        .unwrap_or((1,));
    (
        StatusCode::OK,
        Json(json!({ "needs_setup": user_count.0 == 0 })),
    )
}

pub async fn register(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(req): Json<RegisterRequest>,
) -> impl IntoResponse {
    let ip = extract_client_ip(&headers, peer);
    if !state
        .limiter
        .check(&format!("auth:{}", ip), 10, Duration::from_secs(60))
    {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({ "error": "Too many attempts. Please wait a minute." })),
        );
    }

    let username = req.username.trim().to_lowercase();
    let display_name = req
        .display_name
        .as_deref()
        .map(|s| sanitize_text(s, 32))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| username.clone());
    let invite_code = req.invite_code.trim().to_uppercase();

    if username.len() < 2 || username.len() > 24 || !username.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Username must be 2-24 chars (a-z, 0-9, _, -)" })),
        );
    }

    if req.password.len() < 8 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Password must be at least 8 characters" })),
        );
    }

    if invite_code.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Invite code is required" })),
        );
    }

    let mut tx = match state.db.begin().await {
        Ok(tx) => tx,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Database error" })),
            )
        }
    };

    let invite = sqlx::query_as::<_, InviteRow>("SELECT code, created_by, used_by, created_at, used_at FROM invites WHERE code = ?")
        .bind(&invite_code)
        .fetch_optional(&mut *tx)
        .await;

    match invite {
        Ok(Some(inv)) if inv.used_by.is_none() => {}
        Ok(Some(_)) => {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({ "error": "Invite code has already been used" })),
            )
        }
        Ok(None) => {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({ "error": "Invalid invite code" })),
            )
        }
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Database error" })),
            )
        }
    }

    let user_count: (i64,) = match sqlx::query_as("SELECT COUNT(*) FROM users")
        .fetch_one(&mut *tx)
        .await
    {
        Ok(c) => c,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Database error" })),
            )
        }
    };

    let is_admin: i64 = if user_count.0 == 0 { 1 } else { 0 };
    let password_hash = match hash_password(&req.password) {
        Ok(h) => h,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Failed to hash password" })),
            )
        }
    };

    let user_id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();

    let insert_user = sqlx::query(
        "INSERT INTO users (id, username, display_name, password_hash, is_admin, created_at)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&user_id)
    .bind(&username)
    .bind(&display_name)
    .bind(&password_hash)
    .bind(is_admin)
    .bind(&now)
    .execute(&mut *tx)
    .await;

    if let Err(err) = insert_user {
        let msg = err.to_string();
        if msg.contains("UNIQUE") {
            return (
                StatusCode::CONFLICT,
                Json(json!({ "error": "Username already taken" })),
            );
        }
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to create account" })),
        );
    }

    match sqlx::query("UPDATE invites SET used_by = ?, used_at = ? WHERE code = ? AND used_by IS NULL")
        .bind(&user_id)
        .bind(&now)
        .bind(&invite_code)
        .execute(&mut *tx)
        .await
    {
        Ok(res) if res.rows_affected() == 1 => {}
        Ok(_) => {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({ "error": "Invite code has already been used" })),
            )
        }
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Failed to consume invite" })),
            )
        }
    }

    let token = generate_session_token();
    let token_hash = hash_session_token(&token);
    let expires_at = (Utc::now() + chrono::Duration::days(30)).to_rfc3339();
    if sqlx::query("INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
        .bind(&token_hash)
        .bind(&user_id)
        .bind(&now)
        .bind(&expires_at)
        .execute(&mut *tx)
        .await
        .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to create session" })),
        );
    }

    if tx.commit().await.is_err() {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Database commit failed" })),
        );
    }

    state.hub.broadcast_global(&WsEvent::UsersUpdated).await;

    let user = UserRow {
        id: user_id,
        username,
        display_name,
        password_hash: String::new(),
        is_admin,
        dnd: 0,
        created_at: now,
    };

    (
        StatusCode::CREATED,
        Json(json!({ "token": token, "user": user.to_public(Some(false)) })),
    )
}

pub async fn login(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(req): Json<LoginRequest>,
) -> impl IntoResponse {
    let ip = extract_client_ip(&headers, peer);
    if !state
        .limiter
        .check(&format!("auth:{}", ip), 10, Duration::from_secs(60))
    {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({ "error": "Too many attempts. Please wait a minute." })),
        );
    }

    let username = req.username.trim().to_lowercase();
    let user_key = format!("auth_user:{}", username);
    if state
        .limiter
        .is_limited(&user_key, 5, Duration::from_secs(300))
    {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({ "error": "Too many failed login attempts. Try again in 5 minutes." })),
        );
    }

    let user = sqlx::query_as::<_, UserRow>(
        "SELECT id, username, display_name, password_hash, is_admin, dnd, created_at
         FROM users WHERE username = ?",
    )
    .bind(&username)
    .fetch_optional(&state.db)
    .await;

    let user = match user {
        Ok(Some(u)) => u,
        Ok(None) => {
            let _ = verify_password(&req.password, DUMMY_PASSWORD_HASH);
            state.limiter.record(&user_key, Duration::from_secs(300));
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({ "error": "Invalid username or password" })),
            )
        }
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Database error" })),
            )
        }
    };

    if !verify_password(&req.password, &user.password_hash) {
        state.limiter.record(&user_key, Duration::from_secs(300));
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Invalid username or password" })),
        );
    }

    let token = generate_session_token();
    let token_hash = hash_session_token(&token);
    let now = Utc::now().to_rfc3339();
    let expires_at = (Utc::now() + chrono::Duration::days(30)).to_rfc3339();
    if sqlx::query("INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
        .bind(&token_hash)
        .bind(&user.id)
        .bind(&now)
        .bind(&expires_at)
        .execute(&state.db)
        .await
        .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to create session" })),
        );
    }

    let online = state.hub.is_online(&user.id).await;
    (
        StatusCode::OK,
        Json(json!({ "token": token, "user": user.to_public(Some(online)) })),
    )
}

pub async fn me(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let online = state.hub.is_online(&user.id).await;
    (StatusCode::OK, Json(json!({ "user": user.to_public(Some(online)) })))
}

pub async fn update_me(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<UpdateProfileRequest>,
) -> impl IntoResponse {
    let (_token, mut user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    if !state
        .limiter
        .check(&format!("profile:{}", user.id), 10, Duration::from_secs(60))
    {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({ "error": "Too many attempts. Please wait a minute." })),
        );
    }

    let display_name = sanitize_text(&req.display_name, 32);
    if display_name.chars().count() < 2 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Display name must be 2-32 characters" })),
        );
    }

    if sqlx::query("UPDATE users SET display_name = ? WHERE id = ?")
        .bind(&display_name)
        .bind(&user.id)
        .execute(&state.db)
        .await
        .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to update profile" })),
        );
    }

    user.display_name = display_name;
    state.hub.broadcast_global(&WsEvent::UsersUpdated).await;
    let online = state.hub.is_online(&user.id).await;
    (
        StatusCode::OK,
        Json(json!({ "user": user.to_public(Some(online)) })),
    )
}

pub async fn change_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ChangePasswordRequest>,
) -> impl IntoResponse {
    let (token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    if !state
        .limiter
        .check(&format!("pwchange:{}", user.id), 5, Duration::from_secs(300))
    {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({ "error": "Too many password change attempts. Try again later." })),
        );
    }

    if !verify_password(&req.current_password, &user.password_hash) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Current password is incorrect" })),
        );
    }

    if req.new_password.len() < 8 || req.new_password.len() > 128 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Password must be 8-128 characters" })),
        );
    }

    let new_hash = match hash_password(&req.new_password) {
        Ok(h) => h,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Failed to hash password" })),
            )
        }
    };

    if sqlx::query("UPDATE users SET password_hash = ? WHERE id = ?")
        .bind(&new_hash)
        .bind(&user.id)
        .execute(&state.db)
        .await
        .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to update password" })),
        );
    }

    let token_hash = hash_session_token(&token);
    let _ = sqlx::query("DELETE FROM sessions WHERE user_id = ? AND token != ? AND token != ?")
        .bind(&user.id)
        .bind(&token_hash)
        .bind(&token)
        .execute(&state.db)
        .await;

    (StatusCode::OK, Json(json!({ "ok": true })))
}

pub async fn logout(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    let (token, _user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let token_hash = hash_session_token(&token);
    let _ = sqlx::query("DELETE FROM sessions WHERE token = ? OR token = ?")
        .bind(&token_hash)
        .bind(&token)
        .execute(&state.db)
        .await;

    (StatusCode::OK, Json(json!({ "ok": true })))
}

pub async fn logout_all(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let _ = sqlx::query("DELETE FROM sessions WHERE user_id = ?")
        .bind(&user.id)
        .execute(&state.db)
        .await;

    (StatusCode::OK, Json(json!({ "ok": true })))
}

pub async fn admin_update_user(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(target_id): Path<String>,
    Json(req): Json<AdminUpdateUserRequest>,
) -> impl IntoResponse {
    let (_token, admin) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    if admin.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Admin access required" })),
        );
    }

    let existing = sqlx::query_as::<_, UserRow>(
        "SELECT id, username, display_name, password_hash, is_admin, dnd, created_at
         FROM users WHERE id = ?",
    )
    .bind(&target_id)
    .fetch_optional(&state.db)
    .await;

    let mut target = match existing {
        Ok(Some(u)) => u,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "User not found" })),
            )
        }
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Database error" })),
            )
        }
    };

    if let Some(new_admin) = req.is_admin {
        if target.id == admin.id && !new_admin {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "Cannot remove your own admin privileges" })),
            );
        }
        if target.is_admin != 0 && !new_admin {
            let other_admins: (i64,) =
                sqlx::query_as("SELECT COUNT(*) FROM users WHERE is_admin != 0 AND id != ?")
                    .bind(&target.id)
                    .fetch_one(&state.db)
                    .await
                    .unwrap_or((0,));
            if other_admins.0 == 0 {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": "At least one admin must remain" })),
                );
            }
        }
        target.is_admin = if new_admin { 1 } else { 0 };
    }

    if let Some(ref raw_name) = req.display_name {
        let cleaned = sanitize_text(raw_name, 32);
        if cleaned.chars().count() < 2 {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "Display name must be 2-32 characters" })),
            );
        }
        target.display_name = cleaned;
    }

    if sqlx::query("UPDATE users SET is_admin = ?, display_name = ? WHERE id = ?")
        .bind(target.is_admin)
        .bind(&target.display_name)
        .bind(&target.id)
        .execute(&state.db)
        .await
        .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to update user" })),
        );
    }

    state.hub.broadcast_global(&WsEvent::UsersUpdated).await;
    let online = state.hub.is_online(&target.id).await;
    (
        StatusCode::OK,
        Json(json!({ "user": target.to_public(Some(online)) })),
    )
}

pub async fn admin_revoke_user_sessions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(target_id): Path<String>,
) -> impl IntoResponse {
    let (_token, admin) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    if admin.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Admin access required" })),
        );
    }

    let exists: Option<(i64,)> = sqlx::query_as("SELECT 1 FROM users WHERE id = ?")
        .bind(&target_id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();
    if exists.is_none() {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "User not found" })),
        );
    }

    let _ = sqlx::query("DELETE FROM sessions WHERE user_id = ?")
        .bind(&target_id)
        .execute(&state.db)
        .await;
    state.hub.disconnect_user(&target_id).await;

    (StatusCode::OK, Json(json!({ "ok": true })))
}

pub async fn admin_delete_user(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(target_id): Path<String>,
) -> impl IntoResponse {
    let (_token, admin) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    if admin.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Admin access required" })),
        );
    }

    if target_id == admin.id {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Cannot delete your own account" })),
        );
    }

    let exists: Option<(i64,)> = sqlx::query_as("SELECT 1 FROM users WHERE id = ?")
        .bind(&target_id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();
    if exists.is_none() {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "User not found" })),
        );
    }

    let mut tx = match state.db.begin().await {
        Ok(tx) => tx,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Database error" })),
            )
        }
    };

    let steps = [
        sqlx::query("UPDATE memes SET uploaded_by = ? WHERE uploaded_by = ?")
            .bind(&admin.id)
            .bind(&target_id)
            .execute(&mut *tx)
            .await,
        sqlx::query("UPDATE collection_memes SET added_by = ? WHERE added_by = ?")
            .bind(&admin.id)
            .bind(&target_id)
            .execute(&mut *tx)
            .await,
        sqlx::query("UPDATE rooms SET created_by = ? WHERE created_by = ?")
            .bind(&admin.id)
            .bind(&target_id)
            .execute(&mut *tx)
            .await,
        sqlx::query("DELETE FROM room_invites WHERE invited_by = ?")
            .bind(&target_id)
            .execute(&mut *tx)
            .await,
        sqlx::query("DELETE FROM deliveries WHERE sender_id = ? OR target_user_id = ?")
            .bind(&target_id)
            .bind(&target_id)
            .execute(&mut *tx)
            .await,
        sqlx::query("DELETE FROM sessions WHERE user_id = ?")
            .bind(&target_id)
            .execute(&mut *tx)
            .await,
        sqlx::query("UPDATE invites SET used_by = NULL WHERE used_by = ?")
            .bind(&target_id)
            .execute(&mut *tx)
            .await,
        sqlx::query("UPDATE invites SET created_by = NULL WHERE created_by = ?")
            .bind(&target_id)
            .execute(&mut *tx)
            .await,
        sqlx::query("DELETE FROM users WHERE id = ?")
            .bind(&target_id)
            .execute(&mut *tx)
            .await,
    ];

    if steps.iter().any(|r| r.is_err()) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to delete user" })),
        );
    }

    if tx.commit().await.is_err() {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Database commit failed" })),
        );
    }

    state.hub.disconnect_user(&target_id).await;
    state.hub.broadcast_global(&WsEvent::UsersUpdated).await;

    (StatusCode::OK, Json(json!({ "ok": true })))
}

pub async fn delete_invite(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(code): Path<String>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    if user.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Admin access required" })),
        );
    }

    let upper = code.trim().to_uppercase();
    let existing: Option<InviteRow> = sqlx::query_as(
        "SELECT code, created_by, used_by, created_at, used_at FROM invites WHERE code = ?",
    )
    .bind(&upper)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let Some(inv) = existing else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Invite code not found" })),
        );
    };

    if inv.used_by.is_some() {
        return (
            StatusCode::CONFLICT,
            Json(json!({ "error": "Cannot revoke an already used invite" })),
        );
    }

    let _ = sqlx::query("DELETE FROM invites WHERE code = ?")
        .bind(&upper)
        .execute(&state.db)
        .await;

    (StatusCode::OK, Json(json!({ "ok": true })))
}

pub async fn list_invites(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    if user.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Admin access required" })),
        );
    }

    let invites = sqlx::query_as::<_, InviteRow>(
        "SELECT code, created_by, used_by, created_at, used_at
         FROM invites ORDER BY created_at DESC LIMIT 50",
    )
    .fetch_all(&state.db)
    .await;

    match invites {
        Ok(list) => (StatusCode::OK, Json(json!({ "invites": list }))),
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Database error" })),
        ),
    }
}

pub async fn create_invite(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    if user.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Admin access required" })),
        );
    }

    let code = generate_invite_code();
    let now = Utc::now().to_rfc3339();

    if sqlx::query("INSERT INTO invites (code, created_by, created_at) VALUES (?, ?, ?)")
        .bind(&code)
        .bind(&user.id)
        .bind(&now)
        .execute(&state.db)
        .await
        .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to generate invite" })),
        );
    }

    let invite = InviteRow {
        code,
        created_by: Some(user.id),
        used_by: None,
        created_at: now,
        used_at: None,
    };

    (StatusCode::CREATED, Json(json!({ "invite": invite })))
}

pub async fn list_users(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    let (_token, _user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let users = sqlx::query_as::<_, UserRow>(
        "SELECT id, username, display_name, '' as password_hash, is_admin, dnd, created_at
         FROM users ORDER BY display_name ASC",
    )
    .fetch_all(&state.db)
    .await;

    let online_ids = state.hub.online_user_ids().await;

    match users {
        Ok(rows) => {
            let list: Vec<_> = rows
                .into_iter()
                .map(|u| {
                    let is_online = online_ids.contains(&u.id);
                    u.to_public(Some(is_online))
                })
                .collect();
            (StatusCode::OK, Json(json!({ "users": list })))
        }
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Database error" })),
        ),
    }
}

pub async fn set_my_dnd(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SetDndRequest>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let dnd_int: i64 = if req.dnd { 1 } else { 0 };
    if sqlx::query("UPDATE users SET dnd = ? WHERE id = ?")
        .bind(dnd_int)
        .bind(&user.id)
        .execute(&state.db)
        .await
        .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to update DND state" })),
        );
    }

    state.hub.set_dnd(&user.id, req.dnd).await;
    (StatusCode::OK, Json(json!({ "dnd": req.dnd })))
}

pub async fn get_my_devices(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let devices = state.hub.list_user_devices(&user.id).await;
    (StatusCode::OK, Json(json!({ "devices": devices })))
}

pub async fn set_my_device_mute(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SetDeviceMuteReq>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let device_id = req.device_id.trim();
    if device_id.is_empty() || device_id.len() > 64 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Invalid device_id" })),
        );
    }
    let devices = state
        .hub
        .set_device_muted(&user.id, device_id, req.muted)
        .await;
    (StatusCode::OK, Json(json!({ "devices": devices })))
}

async fn fetch_blocked_ids(pool: &SqlitePool, user_id: &str) -> Vec<String> {
    sqlx::query_as::<_, (String,)>(
        "SELECT blocked_id FROM user_blocks WHERE blocker_id = ? ORDER BY created_at DESC",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await
    .map(|rows| rows.into_iter().map(|(id,)| id).collect())
    .unwrap_or_default()
}

pub async fn list_blocks(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let blocked_user_ids = fetch_blocked_ids(&state.db, &user.id).await;
    (
        StatusCode::OK,
        Json(json!({ "blocked_user_ids": blocked_user_ids })),
    )
}
pub async fn set_blocks(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SetBlocksRequest>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let _ = sqlx::query("DELETE FROM user_blocks WHERE blocker_id = ?")
        .bind(&user.id)
        .execute(&state.db)
        .await;

    let now = Utc::now().to_rfc3339();
    for raw_id in req.blocked_user_ids {
        let target_id = raw_id.trim();
        if target_id.is_empty() || target_id == user.id {
            continue;
        }
        let exists: Option<(i64,)> = sqlx::query_as("SELECT 1 FROM users WHERE id = ?")
            .bind(target_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
        if exists.is_some() {
            let _ = sqlx::query(
                "INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)",
            )
            .bind(&user.id)
            .bind(target_id)
            .bind(&now)
            .execute(&state.db)
            .await;
        }
    }

    let blocked_user_ids = fetch_blocked_ids(&state.db, &user.id).await;
    (
        StatusCode::OK,
        Json(json!({ "blocked_user_ids": blocked_user_ids })),
    )
}
pub async fn add_block(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<BlockUserRequest>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let target_id = req.user_id.trim();
    if target_id.is_empty() || target_id == user.id {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Invalid target user" })),
        );
    }

    let exists: Option<(i64,)> = sqlx::query_as("SELECT 1 FROM users WHERE id = ?")
        .bind(target_id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();
    if exists.is_none() {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "User not found" })),
        );
    }

    let now = Utc::now().to_rfc3339();
    let _ = sqlx::query(
        "INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)",
    )
    .bind(&user.id)
    .bind(target_id)
    .bind(&now)
    .execute(&state.db)
    .await;

    let blocked_user_ids = fetch_blocked_ids(&state.db, &user.id).await;
    (
        StatusCode::OK,
        Json(json!({ "blocked_user_ids": blocked_user_ids })),
    )
}
pub async fn remove_block(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(blocked_id): Path<String>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let _ = sqlx::query("DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?")
        .bind(&user.id)
        .bind(&blocked_id)
        .execute(&state.db)
        .await;

    let blocked_user_ids = fetch_blocked_ids(&state.db, &user.id).await;
    (
        StatusCode::OK,
        Json(json!({ "blocked_user_ids": blocked_user_ids })),
    )
}

pub async fn admin_get_settings(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let (_token, admin) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    if admin.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Admin access required" })),
        );
    }

    let max_bytes = state.max_total_storage_bytes.load(Ordering::Relaxed);
    let (meme_count, used_bytes): (i64, i64) =
        sqlx::query_as("SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM memes")
            .fetch_one(&state.db)
            .await
            .unwrap_or((0, 0));

    (
        StatusCode::OK,
        Json(json!(AdminSettingsResponse {
            max_total_storage_mb: max_bytes / (1024 * 1024),
            max_total_storage_bytes: max_bytes,
            used_bytes,
            meme_count,
            max_upload_mb: state.max_upload_bytes / (1024 * 1024),
        })),
    )
}

pub async fn admin_update_settings(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<AdminUpdateSettingsRequest>,
) -> impl IntoResponse {
    let (_token, admin) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    if admin.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Admin access required" })),
        );
    }

    if !(64..=1_048_576).contains(&req.max_total_storage_mb) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Storage limit must be between 64 MB and 1048576 MB (1 TB)" })),
        );
    }

    let bytes = req.max_total_storage_mb * 1024 * 1024;
    if sqlx::query(
        "INSERT INTO server_settings (key, value) VALUES ('max_total_storage_bytes', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(bytes.to_string())
    .execute(&state.db)
    .await
    .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to save settings" })),
        );
    }

    state
        .max_total_storage_bytes
        .store(bytes, Ordering::Relaxed);

    let (meme_count, used_bytes): (i64, i64) =
        sqlx::query_as("SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM memes")
            .fetch_one(&state.db)
            .await
            .unwrap_or((0, 0));

    (
        StatusCode::OK,
        Json(json!(AdminSettingsResponse {
            max_total_storage_mb: req.max_total_storage_mb,
            max_total_storage_bytes: bytes,
            used_bytes,
            meme_count,
            max_upload_mb: state.max_upload_bytes / (1024 * 1024),
        })),
    )
}
