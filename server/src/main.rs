use std::{env, net::SocketAddr, path::PathBuf};

use snipe_server::ServerConfig;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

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

    let max_upload_mb: usize = env::var("SNIPE_MAX_UPLOAD_MB")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(25);

    let max_total_mb: i64 = env::var("SNIPE_MAX_TOTAL_STORAGE_MB")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(4096);

    let allowed_origins = env::var("SNIPE_ALLOWED_ORIGINS")
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();

    let static_dir = PathBuf::from(
        env::var("SNIPE_STATIC_DIR").unwrap_or_else(|_| "../web/dist".to_string()),
    );

    snipe_server::run_standalone(ServerConfig {
        addr,
        data_dir,
        static_dir: Some(static_dir),
        static_fallback: None,
        max_upload_mb,
        max_total_storage_mb: max_total_mb,
        allowed_origins,
    })
    .await;
}
