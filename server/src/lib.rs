mod auth;
mod collections;
mod db;
mod media;
mod models;
mod rooms;
mod security;
mod ws;

use std::{
    net::SocketAddr,
    path::PathBuf,
    sync::{atomic::AtomicI64, Arc},
};

use axum::{
    body::Body,
    extract::DefaultBodyLimit,
    http::{header, HeaderValue, Method, Request, StatusCode},
    middleware,
    response::{IntoResponse, Response},
    routing::{delete, get, patch, post},
    Json, Router,
};
use serde_json::json;
use sqlx::SqlitePool;
use tokio::{sync::oneshot, task::JoinHandle};
use tower_http::{
    cors::{AllowOrigin, Any, CorsLayer},
    services::{ServeDir, ServeFile},
    trace::TraceLayer,
};
use tracing::info;

use crate::{security::RateLimiter, ws::WsHub};

pub type StaticAssetFn = Arc<dyn Fn(&str) -> Option<(Vec<u8>, String)> + Send + Sync>;

#[derive(Clone)]
pub struct AppState {
    pub db: SqlitePool,
    pub hub: WsHub,
    pub limiter: RateLimiter,
    pub media_dir: PathBuf,
    pub max_upload_bytes: usize,
    pub max_total_storage_bytes: Arc<AtomicI64>,
}

#[derive(Clone)]
pub struct ServerConfig {
    pub addr: SocketAddr,
    pub data_dir: PathBuf,
    pub static_dir: Option<PathBuf>,
    pub static_fallback: Option<StaticAssetFn>,
    pub max_upload_mb: usize,
    pub max_total_storage_mb: i64,
    pub allowed_origins: Vec<String>,
}

pub struct EmbeddedServerHandle {
    pub addr: SocketAddr,
    pub bootstrap_invite: Option<String>,
    shutdown_tx: Option<oneshot::Sender<()>>,
    join_handle: JoinHandle<()>,
}

impl EmbeddedServerHandle {
    pub async fn stop(mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        let _ = self.join_handle.await;
    }
}

async fn health() -> Json<serde_json::Value> {
    Json(json!({
        "status": "ok",
        "version": env!("CARGO_PKG_VERSION"),
        "api_version": 2
    }))
}

async fn build_app(config: &ServerConfig) -> Result<(Router, Option<String>), String> {
    let media_dir = config.data_dir.join("media");
    tokio::fs::create_dir_all(&media_dir)
        .await
        .map_err(|e| format!("Failed to create media directory: {}", e))?;

    let max_upload_bytes = config.max_upload_mb.max(1) * 1024 * 1024;
    let default_storage_bytes = config.max_total_storage_mb.max(64) * 1024 * 1024;

    let (pool, bootstrap_invite) = db::init_db(&config.data_dir)
        .await
        .map_err(|e| format!("Failed to initialize SQLite database: {}", e))?;

    let saved_storage_bytes: Option<(String,)> =
        sqlx::query_as("SELECT value FROM server_settings WHERE key = 'max_total_storage_bytes'")
            .fetch_optional(&pool)
            .await
            .ok()
            .flatten();
    let max_total_storage_bytes = saved_storage_bytes
        .and_then(|(v,)| v.parse::<i64>().ok())
        .filter(|&b| (64 * 1024 * 1024..=1024 * 1024 * 1024 * 1024).contains(&b))
        .unwrap_or(default_storage_bytes);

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
        max_total_storage_bytes: Arc::new(AtomicI64::new(max_total_storage_bytes)),
    };

    let parsed_origins: Vec<HeaderValue> = config
        .allowed_origins
        .iter()
        .map(|s| s.trim())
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
        .route("/auth/setup-status", get(auth::setup_status))
        .route("/auth/register", post(auth::register))
        .route("/auth/login", post(auth::login))
        .route("/auth/me", get(auth::me).patch(auth::update_me))
        .route("/auth/password", post(auth::change_password))
        .route("/auth/logout", post(auth::logout))
        .route("/auth/logout-all", post(auth::logout_all))
        .route(
            "/admin/users/{id}",
            patch(auth::admin_update_user).delete(auth::admin_delete_user),
        )
        .route(
            "/admin/users/{id}/revoke-sessions",
            post(auth::admin_revoke_user_sessions),
        )
        .route(
            "/admin/settings",
            get(auth::admin_get_settings).patch(auth::admin_update_settings),
        )
        .route("/invites", get(auth::list_invites).post(auth::create_invite))
        .route("/invites/{code}", delete(auth::delete_invite))
        .route("/users", get(auth::list_users))
        .route("/users/me/dnd", post(auth::set_my_dnd))
        .route("/users/me/devices", get(auth::get_my_devices))
        .route("/users/me/devices/mute", post(auth::set_my_device_mute))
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
        .route("/memes", get(media::list_memes).post(media::upload_meme))
        .route("/memes/import-url", post(media::import_url))
        .route(
            "/memes/{id}",
            patch(media::patch_meme).delete(media::delete_meme),
        )
        .route("/memes/{id}/favorite", post(media::toggle_favorite))
        .route("/media/{hash}", get(media::serve_media))
        .route("/media/{hash}/thumb", get(media::serve_media_thumb))
        .route("/snipes", get(media::list_snipes).post(media::create_snipe))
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

    let served_from_disk = config
        .static_dir
        .as_ref()
        .filter(|d| d.join("index.html").exists());

    if let Some(static_dir) = served_from_disk {
        info!("Serving static PWA frontend from {}", static_dir.display());
        let spa = ServeDir::new(static_dir)
            .not_found_service(ServeFile::new(static_dir.join("index.html")));
        app = app.fallback_service(spa);
    } else if let Some(resolver) = config.static_fallback.clone() {
        info!("Serving embedded frontend assets");
        app = app.fallback(move |req: Request<Body>| {
            let resolver = resolver.clone();
            async move {
                let raw_path = req.uri().path();
                if raw_path.starts_with("/api/") {
                    return (StatusCode::NOT_FOUND, "Not found").into_response();
                }
                let trimmed = raw_path.trim_start_matches('/');
                let candidate = if trimmed.is_empty() {
                    "index.html"
                } else {
                    trimmed
                };
                if let Some((bytes, mime)) = resolver(candidate) {
                    let mut res = Response::new(Body::from(bytes));
                    if let Ok(val) = HeaderValue::from_str(&mime) {
                        res.headers_mut().insert(header::CONTENT_TYPE, val);
                    }
                    return res;
                }
                (StatusCode::NOT_FOUND, "Not found").into_response()
            }
        });
    } else {
        info!("Running SNIPE server in API-only mode");
    }

    Ok((app, bootstrap_invite))
}

pub async fn start_embedded(config: ServerConfig) -> Result<EmbeddedServerHandle, String> {
    let (app, bootstrap_invite) = build_app(&config).await?;
    let listener = tokio::net::TcpListener::bind(config.addr)
        .await
        .map_err(|e| format!("Failed to bind {}: {}", config.addr, e))?;
    let local_addr = listener
        .local_addr()
        .map_err(|e| format!("Failed to inspect local address: {}", e))?;

    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    info!(
        "SNIPE embedded server v{} listening on http://{}",
        env!("CARGO_PKG_VERSION"),
        local_addr
    );

    let join_handle = tokio::spawn(async move {
        let server = axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .with_graceful_shutdown(async {
            let _ = shutdown_rx.await;
        });
        let _ = server.await;
    });

    Ok(EmbeddedServerHandle {
        addr: local_addr,
        bootstrap_invite,
        shutdown_tx: Some(shutdown_tx),
        join_handle,
    })
}

pub async fn run_standalone(config: ServerConfig) {
    let (app, _bootstrap) = build_app(&config)
        .await
        .expect("Failed to initialize SNIPE server");
    info!(
        "SNIPE server v{} listening on http://{}",
        env!("CARGO_PKG_VERSION"),
        config.addr
    );
    let listener = tokio::net::TcpListener::bind(config.addr)
        .await
        .expect("Failed to bind address");
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await
    .expect("Server error");
}
