mod auth;
mod collections;
mod db;
mod media;
mod models;
mod rooms;
mod security;
mod ws;

use std::{env, net::SocketAddr, path::PathBuf};

use axum::{
    extract::DefaultBodyLimit,
    http::{HeaderValue, Method},
    middleware,
    routing::{delete, get, patch, post},
    Json, Router,
};
use serde_json::json;
use sqlx::SqlitePool;
use tower_http::{
    cors::{AllowOrigin, Any, CorsLayer},
    services::{ServeDir, ServeFile},
    trace::TraceLayer,
};
use tracing::info;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::{security::RateLimiter, ws::WsHub};

#[derive(Clone)]
pub struct AppState {
    pub db: SqlitePool,
    pub hub: WsHub,
    pub limiter: RateLimiter,
    pub media_dir: PathBuf,
    pub max_upload_bytes: usize,
    pub max_total_storage_bytes: i64,
}

async fn health() -> Json<serde_json::Value> {
    Json(json!({ "status": "ok", "version": env!("CARGO_PKG_VERSION") }))
}

#[tokio::main]
async fn main() {
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "snipe_server=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let addr_str = env::var("SNIPE_ADDR").unwrap_or_else(|_| "0.0.0.0:8080".to_string());
    let addr: SocketAddr = addr_str.parse().expect("Invalid SNIPE_ADDR");

    let data_dir =
        PathBuf::from(env::var("SNIPE_DATA_DIR").unwrap_or_else(|_| "./data".to_string()));
    let media_dir = data_dir.join("media");
    tokio::fs::create_dir_all(&media_dir)
        .await
        .expect("Failed to create data/media directory");

    let max_upload_mb: usize = env::var("SNIPE_MAX_UPLOAD_MB")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(25);
    let max_upload_bytes = max_upload_mb * 1024 * 1024;

    let max_total_mb: i64 = env::var("SNIPE_MAX_TOTAL_STORAGE_MB")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(4096);
    let max_total_storage_bytes = max_total_mb * 1024 * 1024;

    let pool = db::init_db(&data_dir)
        .await
        .expect("Failed to initialize SQLite database");

    let hub = WsHub::new();
    let dnd_rows: Vec<(String,)> = sqlx::query_as("SELECT id FROM users WHERE dnd != 0")
        .fetch_all(&pool)
        .await
        .unwrap_or_default();
    hub.seed_dnd(dnd_rows.into_iter().map(|(id,)| id).collect())
        .await;

    let state = AppState {
        db: pool,
        hub,
        limiter: RateLimiter::new(),
        media_dir,
        max_upload_bytes,
        max_total_storage_bytes,
    };

    let allowed_origins_env = env::var("SNIPE_ALLOWED_ORIGINS").unwrap_or_default();
    let parsed_origins: Vec<HeaderValue> = allowed_origins_env
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .filter_map(|s| HeaderValue::from_str(s).ok())
        .collect();

    let cors = if parsed_origins.is_empty() {
        CorsLayer::new()
            .allow_origin(Any)
            .allow_methods([
                Method::GET,
                Method::POST,
                Method::PATCH,
                Method::DELETE,
                Method::OPTIONS,
            ])
            .allow_headers(Any)
    } else {
        info!("CORS restricted to {} origin(s)", parsed_origins.len());
        CorsLayer::new()
            .allow_origin(AllowOrigin::list(parsed_origins))
            .allow_methods([
                Method::GET,
                Method::POST,
                Method::PATCH,
                Method::DELETE,
                Method::OPTIONS,
            ])
            .allow_headers(Any)
    };

    let api = Router::new()
        .route("/health", get(health))
        .route("/auth/register", post(auth::register))
        .route("/auth/login", post(auth::login))
        .route("/auth/me", get(auth::me))
        .route("/auth/logout", post(auth::logout))
        .route("/auth/logout-all", post(auth::logout_all))
        .route("/invites", get(auth::list_invites).post(auth::create_invite))
        .route("/invites/{code}", delete(auth::delete_invite))
        .route("/users", get(auth::list_users))
        .route("/users/me/dnd", post(auth::set_my_dnd))
        .route(
            "/users/me/blocks",
            get(auth::list_blocks)
                .post(auth::add_block)
                .put(auth::set_blocks),
        )
        .route("/users/me/blocks/{user_id}", delete(auth::remove_block))
        .route("/rooms", get(rooms::list_rooms).post(rooms::create_room))
        .route("/rooms/{id}", delete(rooms::delete_room))
        .route("/rooms/{id}/leave", post(rooms::leave_room))
        .route("/rooms/{id}/members", post(rooms::add_room_member))
        .route(
            "/rooms/{id}/members/{user_id}",
            delete(rooms::remove_room_member),
        )
        .route(
            "/rooms/invites/{invite_id}/accept",
            post(rooms::accept_room_invite),
        )
        .route(
            "/rooms/invites/{invite_id}/decline",
            post(rooms::decline_room_invite),
        )
        .route(
            "/collections",
            get(collections::list_collections).post(collections::create_collection),
        )
        .route(
            "/collections/{id}",
            patch(collections::patch_collection).delete(collections::delete_collection),
        )
        .route(
            "/collections/{id}/memes",
            post(collections::add_meme_to_collection),
        )
        .route(
            "/collections/{id}/memes/{meme_id}",
            delete(collections::remove_meme_from_collection),
        )
        .route("/stats", get(rooms::get_stats))
        .route(
            "/memes",
            get(media::list_memes).post(media::upload_meme),
        )
        .route("/memes/import-url", post(media::import_url))
        .route(
            "/memes/{id}",
            patch(media::patch_meme).delete(media::delete_meme),
        )
        .route("/memes/{id}/favorite", post(media::toggle_favorite))
        .route("/media/{hash}", get(media::serve_media))
        .route("/media/{hash}/thumb", get(media::serve_media_thumb))
        .route(
            "/snipes",
            get(media::list_snipes).post(media::create_snipe),
        )
        .route("/ws", get(ws::ws_handler))
        .layer(middleware::from_fn_with_state(
            state.clone(),
            security::global_rate_limit_middleware,
        ))
        .layer(DefaultBodyLimit::max(max_upload_bytes + 1024 * 1024));

    let mut app = Router::new()
        .nest("/api", api)
        .layer(middleware::from_fn(security::security_headers_middleware))
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    let static_dir = PathBuf::from(
        env::var("SNIPE_STATIC_DIR").unwrap_or_else(|_| "../web/dist".to_string()),
    );
    let index_file = static_dir.join("index.html");
    if index_file.exists() {
        info!("Serving static PWA frontend from {}", static_dir.display());
        let spa = ServeDir::new(&static_dir).not_found_service(ServeFile::new(index_file));
        app = app.fallback_service(spa);
    } else {
        info!(
            "Static frontend directory {} not found (API-only mode)",
            static_dir.display()
        );
    }

    info!("SNIPE server v{} listening on http://{}", env!("CARGO_PKG_VERSION"), addr);
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind address");
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await
    .expect("Server error");
}
