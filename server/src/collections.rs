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
        CollectionMemeRequest, CollectionPublic, CreateCollectionRequest, PatchCollectionRequest,
        WsEvent,
    },
    security::sanitize_text,
    AppState,
};

#[derive(FromRow)]
struct CollectionRow {
    id: String,
    name: String,
    description: String,
    is_public: i64,
    created_by: String,
    creator_name: String,
    created_at: String,
}

#[derive(FromRow)]
struct CollectionMemeRow {
    meme_id: String,
    hash: String,
    media_kind: String,
    has_thumb: i64,
}

async fn hydrate_collection(state: &AppState, row: CollectionRow) -> CollectionPublic {
    let items: Vec<CollectionMemeRow> = sqlx::query_as(
        "SELECT cm.meme_id, m.hash, m.media_kind, m.has_thumb
         FROM collection_memes cm
         INNER JOIN memes m ON m.id = cm.meme_id
         WHERE cm.collection_id = ?
         ORDER BY cm.added_at DESC",
    )
    .bind(&row.id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let meme_ids: Vec<String> = items.iter().map(|i| i.meme_id.clone()).collect();
    let meme_count = meme_ids.len();
    let preview_urls: Vec<String> = items
        .iter()
        .filter(|i| i.media_kind == "image" || (i.media_kind == "video" && i.has_thumb != 0))
        .take(4)
        .map(|i| {
            if i.media_kind == "video" && i.has_thumb != 0 {
                format!("/api/media/{}/thumb", i.hash)
            } else {
                format!("/api/media/{}", i.hash)
            }
        })
        .collect();

    CollectionPublic {
        id: row.id,
        name: row.name,
        description: row.description,
        is_public: row.is_public != 0,
        created_by: row.created_by,
        creator_name: row.creator_name,
        meme_ids,
        meme_count,
        preview_urls,
        created_at: row.created_at,
    }
}

async fn fetch_collection_row(state: &AppState, id: &str) -> Option<CollectionRow> {
    sqlx::query_as(
        "SELECT c.id, c.name, c.description, c.is_public, c.created_by, u.display_name AS creator_name, c.created_at
         FROM collections c
         INNER JOIN users u ON u.id = c.created_by
         WHERE c.id = ?",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()
}

pub async fn list_collections(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let rows: Vec<CollectionRow> = match sqlx::query_as(
        "SELECT c.id, c.name, c.description, c.is_public, c.created_by, u.display_name AS creator_name, c.created_at
         FROM collections c
         INNER JOIN users u ON u.id = c.created_by
         WHERE c.is_public = 1 OR c.created_by = ?
         ORDER BY c.created_at DESC",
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

    let mut collections = Vec::with_capacity(rows.len());
    for row in rows {
        collections.push(hydrate_collection(&state, row).await);
    }

    (StatusCode::OK, Json(json!({ "collections": collections })))
}

pub async fn create_collection(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateCollectionRequest>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let name = sanitize_text(&req.name, 50);
    if name.len() < 2 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Collection name must be at least 2 characters" })),
        );
    }
    let description = req
        .description
        .as_deref()
        .map(|s| sanitize_text(s, 180))
        .unwrap_or_default();
    let is_public: i64 = if req.is_public { 1 } else { 0 };

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();

    if sqlx::query(
        "INSERT INTO collections (id, name, description, is_public, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(&description)
    .bind(is_public)
    .bind(&user.id)
    .bind(&now)
    .execute(&state.db)
    .await
    .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to create collection" })),
        );
    }

    match fetch_collection_row(&state, &id).await {
        Some(row) => {
            let col = hydrate_collection(&state, row).await;
            state.hub.broadcast_global(&WsEvent::CollectionsUpdated).await;
            (StatusCode::CREATED, Json(json!({ "collection": col })))
        }
        None => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to load collection" })),
        ),
    }
}

pub async fn patch_collection(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(req): Json<PatchCollectionRequest>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let Some(existing) = fetch_collection_row(&state, &id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Collection not found" })),
        );
    };

    if existing.created_by != user.id && user.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Not allowed to edit this collection" })),
        );
    }

    let name = req
        .name
        .as_deref()
        .map(|s| sanitize_text(s, 50))
        .filter(|s| s.len() >= 2)
        .unwrap_or(existing.name);
    let description = req
        .description
        .as_deref()
        .map(|s| sanitize_text(s, 180))
        .unwrap_or(existing.description);
    let is_public: i64 = match req.is_public {
        Some(b) => if b { 1 } else { 0 },
        None => existing.is_public,
    };

    if sqlx::query("UPDATE collections SET name = ?, description = ?, is_public = ? WHERE id = ?")
        .bind(&name)
        .bind(&description)
        .bind(is_public)
        .bind(&id)
        .execute(&state.db)
        .await
        .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to update collection" })),
        );
    }

    match fetch_collection_row(&state, &id).await {
        Some(row) => {
            let col = hydrate_collection(&state, row).await;
            state.hub.broadcast_global(&WsEvent::CollectionsUpdated).await;
            (StatusCode::OK, Json(json!({ "collection": col })))
        }
        None => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Database error" })),
        ),
    }
}

pub async fn delete_collection(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let Some(existing) = fetch_collection_row(&state, &id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Collection not found" })),
        );
    };

    if existing.created_by != user.id && user.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Not allowed to delete this collection" })),
        );
    }

    let _ = sqlx::query("DELETE FROM collections WHERE id = ?")
        .bind(&id)
        .execute(&state.db)
        .await;

    state.hub.broadcast_global(&WsEvent::CollectionsUpdated).await;

    (StatusCode::OK, Json(json!({ "ok": true })))
}

pub async fn add_meme_to_collection(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(req): Json<CollectionMemeRequest>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let Some(existing) = fetch_collection_row(&state, &id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Collection not found" })),
        );
    };

    if existing.created_by != user.id && user.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Not allowed to modify this collection" })),
        );
    }

    let meme_exists: Option<(i64,)> = sqlx::query_as("SELECT 1 FROM memes WHERE id = ?")
        .bind(&req.meme_id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();
    if meme_exists.is_none() {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Meme not found" })),
        );
    }

    let now = Utc::now().to_rfc3339();
    let _ = sqlx::query(
        "INSERT OR IGNORE INTO collection_memes (collection_id, meme_id, added_by, added_at)
         VALUES (?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&req.meme_id)
    .bind(&user.id)
    .bind(&now)
    .execute(&state.db)
    .await;

    match fetch_collection_row(&state, &id).await {
        Some(row) => {
            let col = hydrate_collection(&state, row).await;
            state.hub.broadcast_global(&WsEvent::CollectionsUpdated).await;
            (StatusCode::OK, Json(json!({ "collection": col })))
        }
        None => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Database error" })),
        ),
    }
}

pub async fn remove_meme_from_collection(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, meme_id)): Path<(String, String)>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let Some(existing) = fetch_collection_row(&state, &id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Collection not found" })),
        );
    };

    if existing.created_by != user.id && user.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Not allowed to modify this collection" })),
        );
    }

    let _ = sqlx::query("DELETE FROM collection_memes WHERE collection_id = ? AND meme_id = ?")
        .bind(&id)
        .bind(&meme_id)
        .execute(&state.db)
        .await;

    match fetch_collection_row(&state, &id).await {
        Some(row) => {
            let col = hydrate_collection(&state, row).await;
            state.hub.broadcast_global(&WsEvent::CollectionsUpdated).await;
            (StatusCode::OK, Json(json!({ "collection": col })))
        }
        None => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Database error" })),
        ),
    }
}
