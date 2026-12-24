use std::path::Path;

use rand::RngCore;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use sqlx::SqlitePool;
use tracing::info;

pub async fn init_db(data_dir: &Path) -> Result<(SqlitePool, Option<String>), sqlx::Error> {
    let db_path = data_dir.join("snipe.db");
    let options = SqliteConnectOptions::new()
        .filename(&db_path)
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .foreign_keys(true);

    let pool = SqlitePoolOptions::new()
        .max_connections(8)
        .connect_with(options)
        .await?;

    run_migrations(&pool).await?;
    let bootstrap_invite = ensure_bootstrap_invite(&pool).await?;

    Ok((pool, bootstrap_invite))
}

async fn run_migrations(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    let stmts = [
        "CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            username TEXT UNIQUE NOT NULL,
            display_name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            is_admin INTEGER NOT NULL DEFAULT 0,
            dnd INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        )",
        "CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at TEXT NOT NULL
        )",
        "CREATE TABLE IF NOT EXISTS invites (
            code TEXT PRIMARY KEY,
            created_by TEXT,
            used_by TEXT,
            created_at TEXT NOT NULL,
            used_at TEXT
        )",
        "CREATE TABLE IF NOT EXISTS memes (
            id TEXT PRIMARY KEY,
            hash TEXT UNIQUE NOT NULL,
            ext TEXT NOT NULL,
            mime_type TEXT NOT NULL,
            media_kind TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            title TEXT NOT NULL,
            tags TEXT NOT NULL DEFAULT '',
            uploaded_by TEXT NOT NULL REFERENCES users(id),
            has_thumb INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        )",
        "CREATE TABLE IF NOT EXISTS favorites (
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            meme_id TEXT NOT NULL REFERENCES memes(id) ON DELETE CASCADE,
            PRIMARY KEY (user_id, meme_id)
        )",
        "CREATE TABLE IF NOT EXISTS rooms (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            created_by TEXT NOT NULL REFERENCES users(id),
            created_at TEXT NOT NULL
        )",
        "CREATE TABLE IF NOT EXISTS room_members (
            room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            PRIMARY KEY (room_id, user_id)
        )",
        "CREATE TABLE IF NOT EXISTS room_invites (
            id TEXT PRIMARY KEY,
            room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
            invited_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            invited_by TEXT NOT NULL REFERENCES users(id),
            created_at TEXT NOT NULL,
            UNIQUE(room_id, invited_user_id)
        )",
        "CREATE TABLE IF NOT EXISTS user_blocks (
            blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at TEXT NOT NULL,
            PRIMARY KEY (blocker_id, blocked_id)
        )",
        "CREATE TABLE IF NOT EXISTS collections (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            is_public INTEGER NOT NULL DEFAULT 1,
            created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at TEXT NOT NULL
        )",
        "CREATE TABLE IF NOT EXISTS collection_memes (
            collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
            meme_id TEXT NOT NULL REFERENCES memes(id) ON DELETE CASCADE,
            added_by TEXT NOT NULL REFERENCES users(id),
            added_at TEXT NOT NULL,
            PRIMARY KEY (collection_id, meme_id)
        )",
        "CREATE TABLE IF NOT EXISTS deliveries (
            id TEXT PRIMARY KEY,
            meme_id TEXT NOT NULL REFERENCES memes(id) ON DELETE CASCADE,
            sender_id TEXT NOT NULL REFERENCES users(id),
            target_user_id TEXT,
            target_room_id TEXT,
            caption TEXT NOT NULL DEFAULT '',
            volume REAL NOT NULL DEFAULT 1.0,
            created_at TEXT NOT NULL
        )",
        "CREATE TABLE IF NOT EXISTS server_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )",
        "CREATE INDEX IF NOT EXISTS idx_memes_created_at ON memes(created_at DESC)",
        "CREATE INDEX IF NOT EXISTS idx_deliveries_created_at ON deliveries(created_at DESC)",
        "CREATE INDEX IF NOT EXISTS idx_deliveries_meme_id ON deliveries(meme_id)",
        "CREATE INDEX IF NOT EXISTS idx_collections_created_at ON collections(created_at DESC)",
    ];

    for stmt in stmts {
        sqlx::query(stmt).execute(pool).await?;
    }

    // Idempotent column additions for existing v0.1 databases
    let _ = sqlx::query("ALTER TABLE deliveries ADD COLUMN target_room_id TEXT")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE memes ADD COLUMN has_thumb INTEGER NOT NULL DEFAULT 0")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE users ADD COLUMN dnd INTEGER NOT NULL DEFAULT 0")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE sessions ADD COLUMN expires_at TEXT")
        .execute(pool)
        .await;
    let _ = sqlx::query(
        "DELETE FROM sessions WHERE expires_at IS NOT NULL AND expires_at < ?",
    )
    .bind(chrono::Utc::now().to_rfc3339())
    .execute(pool)
    .await;

    Ok(())
}

pub fn generate_invite_code() -> String {
    let mut bytes = [0u8; 3];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    let suffix = hex::encode_upper(bytes);
    format!("SNIPE-{}", suffix)
}

async fn ensure_bootstrap_invite(pool: &SqlitePool) -> Result<Option<String>, sqlx::Error> {
    let user_count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users")
        .fetch_one(pool)
        .await?;

    if user_count.0 > 0 {
        return Ok(None);
    }

    let existing_invite: Option<(String,)> =
        sqlx::query_as("SELECT code FROM invites WHERE used_by IS NULL LIMIT 1")
            .fetch_optional(pool)
            .await?;

    let code = if let Some((code,)) = existing_invite {
        code
    } else {
        let code = generate_invite_code();
        let now = chrono::Utc::now().to_rfc3339();
        sqlx::query("INSERT INTO invites (code, created_by, created_at) VALUES (?, NULL, ?)")
            .bind(&code)
            .bind(&now)
            .execute(pool)
            .await?;
        code
    };

    info!("================================================");
    info!("INITIAL ADMIN INVITE CODE: {}", code);
    info!("================================================");

    Ok(Some(code))
}
