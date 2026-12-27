use std::{
    collections::HashSet,
    net::IpAddr,
    path::PathBuf,
    process::Stdio,
    sync::atomic::Ordering,
    time::Duration,
};

use axum::{
    body::Body,
    extract::{Multipart, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, Request, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use chrono::Utc;
use serde_json::json;
use tokio::process::Command;
use tower::ServiceExt;
use tower_http::services::ServeFile;
use uuid::Uuid;

use crate::{
    auth::require_auth,
    models::{
        CreateSnipeRequest, DeliveryPublic, DeliveryQueryRow, ImportUrlRequest, MemeListQuery,
        MemeQueryRow, PatchMemeRequest, WsEvent,
    },
    security::sanitize_text,
    AppState,
};

fn allowed_media_info(mime: &str) -> Option<(&'static str, &'static str)> {
    match mime {
        "image/png" => Some(("png", "image")),
        "image/jpeg" => Some(("jpg", "image")),
        "image/webp" => Some(("webp", "image")),
        "image/gif" => Some(("gif", "image")),
        "video/mp4" => Some(("mp4", "video")),
        "video/webm" => Some(("webm", "video")),
        "audio/mpeg" => Some(("mp3", "audio")),
        "audio/ogg" => Some(("ogg", "audio")),
        _ => None,
    }
}

fn clean_title(raw: Option<String>, fallback: &str) -> String {
    let base = raw.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let candidate = match base {
        Some(t) => t.to_string(),
        None => {
            let trimmed = fallback.trim();
            if trimmed.is_empty() {
                "Untitled".to_string()
            } else {
                PathBuf::from(trimmed)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("Untitled")
                    .replace(['_', '-'], " ")
            }
        }
    };
    let cleaned = sanitize_text(&candidate, 80);
    if cleaned.is_empty() {
        "Untitled".to_string()
    } else {
        cleaned
    }
}

fn is_global_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            let cgnat = o[0] == 100 && (64..=127).contains(&o[1]);
            let benchmark = o[0] == 198 && (18..=19).contains(&o[1]);
            !v4.is_private()
                && !v4.is_loopback()
                && !v4.is_link_local()
                && !v4.is_broadcast()
                && !v4.is_documentation()
                && !v4.is_unspecified()
                && !v4.is_multicast()
                && !cgnat
                && !benchmark
        }
        IpAddr::V6(v6) => {
            if let Some(mapped) = v6.to_ipv4_mapped() {
                return is_global_ip(IpAddr::V4(mapped));
            }
            let seg0 = v6.segments()[0];
            let unique_local = (seg0 & 0xfe00) == 0xfc00;
            let link_local = (seg0 & 0xffc0) == 0xfe80;
            !v6.is_loopback()
                && !v6.is_unspecified()
                && !v6.is_multicast()
                && !unique_local
                && !link_local
        }
    }
}

async fn validate_public_url(raw: &str) -> Result<(url::Url, std::net::SocketAddr), String> {
    let parsed = url::Url::parse(raw.trim()).map_err(|_| "Invalid URL".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("Only http:// and https:// URLs are allowed".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URLs with embedded credentials are not allowed".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL must include a host".to_string())?;
    let host_clean = host.trim_start_matches('[').trim_end_matches(']');
    let port = parsed
        .port_or_known_default()
        .ok_or_else(|| "Invalid URL port".to_string())?;

    let addrs = tokio::net::lookup_host((host_clean, port))
        .await
        .map_err(|_| "Could not resolve host".to_string())?;
    let mut first_addr: Option<std::net::SocketAddr> = None;
    for addr in addrs {
        if !is_global_ip(addr.ip()) {
            return Err("Blocked private or internal network address".to_string());
        }
        if first_addr.is_none() {
            first_addr = Some(addr);
        }
    }
    let Some(resolved) = first_addr else {
        return Err("Host did not resolve to any IP".to_string());
    };
    Ok((parsed, resolved))
}

async fn try_generate_thumbnail(video_path: &PathBuf, thumb_path: &PathBuf) -> bool {
    let video_str = video_path.to_string_lossy().to_string();
    let thumb_str = thumb_path.to_string_lossy().to_string();

    for seek in ["00:00:00.5", "0"] {
        let result = tokio::time::timeout(
            Duration::from_secs(15),
            Command::new("ffmpeg")
                .stdin(Stdio::null())
                .args([
                    "-nostdin",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-y",
                    "-ss",
                    seek,
                    "-i",
                    &video_str,
                    "-vframes",
                    "1",
                    "-vf",
                    "scale=480:-2",
                    "-q:v",
                    "4",
                    &thumb_str,
                ])
                .kill_on_drop(true)
                .output(),
        )
        .await;

        match result {
            Ok(Ok(out)) if out.status.success() && thumb_path.exists() => return true,
            Ok(Err(_)) | Err(_) => return false,
            _ => continue,
        }
    }
    false
}

async fn run_ffmpeg(args: &[&str], timeout_secs: u64) -> Result<(), String> {
    let output = tokio::time::timeout(
        Duration::from_secs(timeout_secs),
        Command::new("ffmpeg")
            .stdin(Stdio::null())
            .args(args)
            .kill_on_drop(true)
            .output(),
    )
    .await;

    match output {
        Ok(Ok(out)) if out.status.success() => Ok(()),
        Ok(Ok(out)) => {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let detail = if stderr.is_empty() {
                format!("exit status {}", out.status)
            } else {
                stderr.chars().take(240).collect()
            };
            Err(detail)
        }
        Ok(Err(e)) => Err(format!("Failed to start ffmpeg: {}", e)),
        Err(_) => Err(format!("ffmpeg timed out after {}s", timeout_secs)),
    }
}

async fn try_trim_video(
    state: &AppState,
    bytes: &[u8],
    ext: &str,
    start: f64,
    end: f64,
    normalize_audio: bool,
) -> Result<(Vec<u8>, &'static str), String> {
    let tmp_dir = state
        .media_dir
        .parent()
        .unwrap_or(&state.media_dir)
        .join("tmp");
    tokio::fs::create_dir_all(&tmp_dir)
        .await
        .map_err(|e| format!("Failed to prepare temp directory: {}", e))?;

    let id = Uuid::new_v4().to_string();
    let in_path = tmp_dir.join(format!("{}.in.{}", id, ext));
    let out_mp4 = tmp_dir.join(format!("{}.out.mp4", id));
    let copy_ext: &'static str = if ext == "webm" { "webm" } else { "mp4" };
    let out_copy = tmp_dir.join(format!("{}.copy.{}", id, copy_ext));

    if let Err(e) = tokio::fs::write(&in_path, bytes).await {
        let _ = tokio::fs::remove_file(&in_path).await;
        return Err(format!("Failed to write temp video: {}", e));
    }

    let safe_start = start.max(0.0);
    let clip_dur = (end - safe_start).max(0.3);
    let start_s = format!("{:.3}", safe_start);
    let dur_s = format!("{:.3}", clip_dur);
    let in_s = in_path.to_string_lossy().to_string();
    let out_mp4_s = out_mp4.to_string_lossy().to_string();
    let out_copy_s = out_copy.to_string_lossy().to_string();

    let run_reencode = |with_loudnorm: bool| {
        let mut args = vec![
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-ss",
            &start_s,
            "-i",
            &in_s,
            "-t",
            &dur_s,
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-pix_fmt",
            "yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-crf",
            "25",
            "-maxrate",
            "2500k",
            "-bufsize",
            "5000k",
        ];
        if with_loudnorm {
            args.extend(["-af", "loudnorm=I=-16:TP=-1.5:LRA=11"]);
        }
        args.extend([
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            &out_mp4_s,
        ]);
        args
    };

    let run_copy = || {
        let mut args = vec![
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-ss",
            &start_s,
            "-i",
            &in_s,
            "-t",
            &dur_s,
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-c",
            "copy",
            "-avoid_negative_ts",
            "make_zero",
        ];
        if copy_ext == "mp4" {
            args.extend(["-movflags", "+faststart"]);
        }
        args.push(&out_copy_s);
        args
    };

    let mut last_err: Option<String> = None;
    let mut final_res: Option<(Vec<u8>, &'static str)> = None;

    let prefer_reencode = clip_dur <= 25.0 || normalize_audio;
    if prefer_reencode {
        let args = run_reencode(normalize_audio);
        let mut reencode_res = run_ffmpeg(&args, 120).await;
        if reencode_res.is_err() && normalize_audio {
            tracing::warn!(
                "Trim with loudnorm failed ({:?}); retrying without loudnorm",
                reencode_res.as_ref().err()
            );
            let retry_args = run_reencode(false);
            reencode_res = run_ffmpeg(&retry_args, 120).await;
        }
        match reencode_res {
            Ok(()) => match tokio::fs::read(&out_mp4).await {
                Ok(data) if !data.is_empty() && data.len() <= state.max_upload_bytes => {
                    final_res = Some((data, "mp4"));
                }
                Ok(data) if data.is_empty() => {
                    last_err = Some("Trimmed video output is empty".to_string());
                }
                Ok(_) => {
                    last_err = Some(format!(
                        "Trimmed video exceeds limit of {} MB",
                        state.max_upload_bytes / (1024 * 1024)
                    ));
                }
                Err(e) => {
                    last_err = Some(format!("Failed to read trimmed video: {}", e));
                }
            },
            Err(e) => {
                tracing::warn!("Video trim re-encode failed: {}", e);
                last_err = Some(e);
            }
        }
    }

    if final_res.is_none() {
        let copy_args = run_copy();
        match run_ffmpeg(&copy_args, 30).await {
            Ok(()) => match tokio::fs::read(&out_copy).await {
                Ok(data) if !data.is_empty() && data.len() <= state.max_upload_bytes => {
                    final_res = Some((data, copy_ext));
                }
                Ok(data) if data.is_empty() => {
                    last_err = Some("Trimmed video output is empty".to_string());
                }
                Ok(_) => {
                    last_err = Some(format!(
                        "Trimmed video exceeds limit of {} MB",
                        state.max_upload_bytes / (1024 * 1024)
                    ));
                }
                Err(e) => {
                    last_err = Some(format!("Failed to read trimmed video: {}", e));
                }
            },
            Err(e) => {
                tracing::warn!("Video trim stream copy failed: {}", e);
                if last_err.is_none() {
                    last_err = Some(e);
                } else {
                    last_err = Some(format!("{} (copy fallback: {})", last_err.unwrap(), e));
                }
            }
        }
    }

    let _ = tokio::fs::remove_file(&in_path).await;
    let _ = tokio::fs::remove_file(&out_mp4).await;
    let _ = tokio::fs::remove_file(&out_copy).await;

    match final_res {
        Some(ok) => Ok(ok),
        None => Err(format!(
            "Failed to trim video: {}",
            last_err.unwrap_or_else(|| "unknown ffmpeg error".to_string())
        )),
    }
}

async fn try_normalize_audio(
    state: &AppState,
    bytes: &[u8],
    ext: &str,
    media_kind: &str,
) -> Option<Vec<u8>> {
    if media_kind != "video" && media_kind != "audio" {
        return None;
    }
    let tmp_dir = state
        .media_dir
        .parent()
        .unwrap_or(&state.media_dir)
        .join("tmp");
    if tokio::fs::create_dir_all(&tmp_dir).await.is_err() {
        return None;
    }

    let id = Uuid::new_v4().to_string();
    let in_path = tmp_dir.join(format!("{}.in.{}", id, ext));
    let out_ext = if media_kind == "video" {
        if ext == "webm" { "webm" } else { "mp4" }
    } else if ext == "ogg" {
        "ogg"
    } else {
        "mp3"
    };
    let out_path = tmp_dir.join(format!("{}.out.{}", id, out_ext));

    if tokio::fs::write(&in_path, bytes).await.is_err() {
        return None;
    }

    let in_s = in_path.to_string_lossy().to_string();
    let out_s = out_path.to_string_lossy().to_string();

    let args: Vec<&str> = if media_kind == "video" {
        if out_ext == "webm" {
            vec![
                "-nostdin",
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-i",
                &in_s,
                "-c:v",
                "copy",
                "-af",
                "loudnorm=I=-16:TP=-1.5:LRA=11",
                "-c:a",
                "libopus",
                &out_s,
            ]
        } else {
            vec![
                "-nostdin",
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-i",
                &in_s,
                "-c:v",
                "copy",
                "-af",
                "loudnorm=I=-16:TP=-1.5:LRA=11",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
                &out_s,
            ]
        }
    } else if out_ext == "ogg" {
        vec![
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            &in_s,
            "-af",
            "loudnorm=I=-16:TP=-1.5:LRA=11",
            "-c:a",
            "libopus",
            &out_s,
        ]
    } else {
        vec![
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            &in_s,
            "-af",
            "loudnorm=I=-16:TP=-1.5:LRA=11",
            "-c:a",
            "libmp3lame",
            "-q:a",
            "2",
            &out_s,
        ]
    };

    let status = tokio::time::timeout(
        Duration::from_secs(60),
        Command::new("ffmpeg")
            .stdin(Stdio::null())
            .args(&args)
            .kill_on_drop(true)
            .status(),
    )
    .await;

    let result = match status {
        Ok(Ok(st)) if st.success() => tokio::fs::read(&out_path).await.ok(),
        _ => None,
    };

    let _ = tokio::fs::remove_file(&in_path).await;
    let _ = tokio::fs::remove_file(&out_path).await;

    result.filter(|b| !b.is_empty() && b.len() <= state.max_upload_bytes)
}

async fn store_validated_media(
    state: &AppState,
    user_id: &str,
    bytes: Vec<u8>,
    title_field: Option<String>,
    tags_field: String,
    fallback_name: &str,
) -> (StatusCode, Json<serde_json::Value>) {
    if bytes.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Uploaded file is empty" })),
        );
    }

    if bytes.len() > state.max_upload_bytes {
        return (
            StatusCode::PAYLOAD_TOO_LARGE,
            Json(json!({
                "error": format!(
                    "File exceeds limit of {} MB",
                    state.max_upload_bytes / (1024 * 1024)
                )
            })),
        );
    }

    let Some(kind) = infer::get(&bytes) else {
        return (
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            Json(json!({ "error": "Unrecognized file type" })),
        );
    };

    let mime_type = kind.mime_type().to_string();
    let Some((ext, media_kind)) = allowed_media_info(&mime_type) else {
        return (
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            Json(json!({
                "error": format!("Unsupported media type: {}", mime_type)
            })),
        );
    };

    let hash = blake3::hash(&bytes).to_hex().to_string();

    // Check deduplication by BLAKE3 hash
    let existing = fetch_meme_by_hash(state, &hash, user_id).await;
    if let Ok(Some(meme)) = existing {
        return (
            StatusCode::OK,
            Json(json!({ "meme": meme.into_public(), "deduplicated": true })),
        );
    }

    // Enforce total vault storage quota
    let (used_bytes,): (i64,) = sqlx::query_as("SELECT COALESCE(SUM(size_bytes), 0) FROM memes")
        .fetch_one(&state.db)
        .await
        .unwrap_or((0,));
    if used_bytes + (bytes.len() as i64) > state.max_total_storage_bytes.load(Ordering::Relaxed) {
        return (
            StatusCode::INSUFFICIENT_STORAGE,
            Json(json!({ "error": "Vault storage quota exceeded" })),
        );
    }

    let media_path = state.media_dir.join(format!("{}.{}", hash, ext));
    if !media_path.exists() {
        if tokio::fs::write(&media_path, &bytes).await.is_err() {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Failed to store media file" })),
            );
        }
    }

    let mut has_thumb: i64 = 0;
    if media_kind == "video" {
        let thumb_path = state.media_dir.join(format!("{}.thumb.jpg", hash));
        if thumb_path.exists() || try_generate_thumbnail(&media_path, &thumb_path).await {
            has_thumb = 1;
        }
    }

    let id = Uuid::new_v4().to_string();
    let title = clean_title(title_field, fallback_name);
    let now = Utc::now().to_rfc3339();
    let size_bytes = bytes.len() as i64;

    if sqlx::query(
        "INSERT INTO memes (id, hash, ext, mime_type, media_kind, size_bytes, title, tags, uploaded_by, has_thumb, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&hash)
    .bind(ext)
    .bind(&mime_type)
    .bind(media_kind)
    .bind(size_bytes)
    .bind(&title)
    .bind(&tags_field)
    .bind(user_id)
    .bind(has_thumb)
    .bind(&now)
    .execute(&state.db)
    .await
    .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to save meme record" })),
        );
    }

    let created = fetch_meme_by_id(state, &id, user_id).await;
    match created {
        Ok(Some(row)) => {
            state.hub.broadcast_global(&WsEvent::MemesUpdated).await;
            (
                StatusCode::CREATED,
                Json(json!({ "meme": row.into_public(), "deduplicated": false })),
            )
        }
        _ => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to load created meme" })),
        ),
    }
}

pub async fn upload_meme(
    State(state): State<AppState>,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    if !state
        .limiter
        .check(&format!("upload:{}", user.id), 20, Duration::from_secs(300))
    {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({ "error": "Upload rate limit reached. Try again shortly." })),
        );
    }

    let mut file_bytes: Option<Vec<u8>> = None;
    let mut file_name: String = String::new();
    let mut title_field: Option<String> = None;
    let mut tags_field: String = String::new();
    let mut trim_start: Option<f64> = None;
    let mut trim_end: Option<f64> = None;
    let mut normalize_audio = false;

    while let Ok(Some(field)) = multipart.next_field().await {
        let name = field.name().unwrap_or_default().to_string();
        match name.as_str() {
            "file" => {
                if let Some(fname) = field.file_name() {
                    file_name = fname.to_string();
                }
                match field.bytes().await {
                    Ok(bytes) => {
                        if bytes.len() > state.max_upload_bytes {
                            return (
                                StatusCode::PAYLOAD_TOO_LARGE,
                                Json(json!({
                                    "error": format!(
                                        "File exceeds limit of {} MB",
                                        state.max_upload_bytes / (1024 * 1024)
                                    )
                                })),
                            );
                        }
                        file_bytes = Some(bytes.to_vec());
                    }
                    Err(_) => {
                        return (
                            StatusCode::BAD_REQUEST,
                            Json(json!({ "error": "Failed to read uploaded file" })),
                        )
                    }
                }
            }
            "title" => {
                if let Ok(val) = field.text().await {
                    title_field = Some(val);
                }
            }
            "tags" => {
                if let Ok(val) = field.text().await {
                    tags_field = sanitize_text(&val, 160);
                }
            }
            "trim_start" => {
                if let Ok(val) = field.text().await {
                    trim_start = val.trim().parse::<f64>().ok();
                }
            }
            "trim_end" => {
                if let Ok(val) = field.text().await {
                    trim_end = val.trim().parse::<f64>().ok();
                }
            }
            "normalize_audio" => {
                if let Ok(val) = field.text().await {
                    let v = val.trim();
                    normalize_audio = v == "1" || v.eq_ignore_ascii_case("true");
                }
            }
            _ => {}
        }
    }

    let Some(mut bytes) = file_bytes else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Missing file field" })),
        );
    };

    let mut trimmed_applied = false;
    if let (Some(start), Some(end)) = (trim_start, trim_end) {
        if start.is_finite() && end.is_finite() && start >= 0.0 && end > start && (end - start) >= 0.3
        {
            if let Some(kind) = infer::get(&bytes) {
                if let Some((ext, "video")) = allowed_media_info(kind.mime_type()) {
                    match try_trim_video(&state, &bytes, ext, start, end, normalize_audio).await {
                        Ok((trimmed, _out_ext)) => {
                            bytes = trimmed;
                            trimmed_applied = true;
                        }
                        Err(msg) => {
                            return (
                                StatusCode::UNPROCESSABLE_ENTITY,
                                Json(json!({ "error": msg })),
                            );
                        }
                    }
                }
            }
        }
    }

    if normalize_audio && !trimmed_applied {
        if let Some(kind) = infer::get(&bytes) {
            if let Some((ext, media_kind)) = allowed_media_info(kind.mime_type()) {
                if let Some(norm) = try_normalize_audio(&state, &bytes, ext, media_kind).await {
                    bytes = norm;
                }
            }
        }
    }

    store_validated_media(&state, &user.id, bytes, title_field, tags_field, &file_name).await
}

pub async fn import_url(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ImportUrlRequest>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    if !state
        .limiter
        .check(&format!("import:{}", user.id), 10, Duration::from_secs(300))
    {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({ "error": "Import rate limit reached. Try again shortly." })),
        );
    }

    let (parsed, initial_addr) = match validate_public_url(&req.url).await {
        Ok(v) => v,
        Err(e) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))),
    };

    let tags_field = sanitize_text(req.tags.as_deref().unwrap_or(""), 160);
    let url_fallback_name = parsed
        .path_segments()
        .and_then(|mut segs| segs.next_back())
        .filter(|s| !s.is_empty())
        .unwrap_or("Imported Meme")
        .to_string();

    // Step A: Attempt direct media download with manual SSRF redirect guard & DNS pinning
    let mut current_url = parsed.clone();
    let mut current_addr = initial_addr;
    let mut final_resp: Option<reqwest::Response> = None;

    for _hop in 0..=5 {
        let Some(host) = current_url.host_str() else {
            break;
        };
        let host_clean = host.trim_start_matches('[').trim_end_matches(']').to_string();
        let Ok(client) = reqwest::Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(reqwest::redirect::Policy::none())
            .resolve(&host_clean, current_addr)
            .user_agent("SNIPE/1.0")
            .build()
        else {
            break;
        };

        let Ok(resp) = client.get(current_url.clone()).send().await else {
            break;
        };

        if resp.status().is_redirection() {
            let Some(loc) = resp.headers().get(header::LOCATION).and_then(|v| v.to_str().ok())
            else {
                break;
            };
            let Ok(next_url) = current_url.join(loc) else {
                break;
            };
            match validate_public_url(next_url.as_str()).await {
                Ok((validated_url, next_addr)) => {
                    current_url = validated_url;
                    current_addr = next_addr;
                    continue;
                }
                Err(e) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))),
            }
        }

        final_resp = Some(resp);
        break;
    }

    if let Some(mut resp) = final_resp {
        if resp.status().is_success() {
            let too_big = resp
                .content_length()
                .map(|l| l as usize > state.max_upload_bytes)
                .unwrap_or(false);
            if too_big {
                return (
                    StatusCode::PAYLOAD_TOO_LARGE,
                    Json(json!({ "error": "Remote file exceeds upload limit" })),
                );
            }

            let mut buf: Vec<u8> = Vec::new();
            let mut stream_ok = true;
            while let Ok(maybe_chunk) = resp.chunk().await {
                match maybe_chunk {
                    Some(chunk) => {
                        if buf.len().saturating_add(chunk.len()) > state.max_upload_bytes {
                            return (
                                StatusCode::PAYLOAD_TOO_LARGE,
                                Json(json!({ "error": "Remote file exceeds upload limit" })),
                            );
                        }
                        buf.extend_from_slice(&chunk);
                    }
                    None => break,
                }
                if buf.len() > state.max_upload_bytes {
                    stream_ok = false;
                    break;
                }
            }

            if stream_ok && !buf.is_empty() {
                if let Some(kind) = infer::get(&buf) {
                    if let Some((ext, media_kind)) = allowed_media_info(kind.mime_type()) {
                        let final_bytes = if req.normalize_audio {
                            try_normalize_audio(&state, &buf, ext, media_kind)
                                .await
                                .unwrap_or(buf)
                        } else {
                            buf
                        };
                        return store_validated_media(
                            &state,
                            &user.id,
                            final_bytes,
                            req.title,
                            tags_field,
                            &url_fallback_name,
                        )
                        .await;
                    }
                }
            }
        }
    }

    // Step B: Fall back to yt-dlp for YouTube Shorts / TikTok / Reels / etc.
    let tmp_dir = state
        .media_dir
        .parent()
        .unwrap_or(&state.media_dir)
        .join("tmp");
    if tokio::fs::create_dir_all(&tmp_dir).await.is_err() {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to create temporary directory" })),
        );
    }

    let id = Uuid::new_v4().to_string();
    let tpl = tmp_dir
        .join(format!("{}.%(ext)s", id))
        .to_string_lossy()
        .to_string();
    let max_mb = state.max_upload_bytes / (1024 * 1024);
    let max_fs_arg = format!("{}M", max_mb.max(1));

    let ytdlp_res = tokio::time::timeout(
        Duration::from_secs(45),
        Command::new("yt-dlp")
            .args([
                "--no-playlist",
                "--no-warnings",
                "--no-exec",
                "--proto",
                "https,http",
                "--max-filesize",
                &max_fs_arg,
                "--match-filter",
                "duration <= 60",
                "-f",
                "bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/b[ext=mp4]/b",
                "--merge-output-format",
                "mp4",
                "--recode-video",
                "mp4",
                "-o",
                &tpl,
                "--",
                current_url.as_str(),
            ])
            .kill_on_drop(true)
            .output(),
    )
    .await;

    let mut found_file: Option<PathBuf> = None;
    if let Ok(mut entries) = tokio::fs::read_dir(&tmp_dir).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            let fname = entry.file_name().to_string_lossy().to_string();
            if fname.starts_with(&id) {
                found_file = Some(entry.path());
                break;
            }
        }
    }

    let Some(file_path) = found_file else {
        let detail = match ytdlp_res {
            Ok(Err(_)) => "URL is not a direct media file and yt-dlp is not available",
            Err(_) => "Import timed out (video may be too large or slow)",
            Ok(Ok(out)) => {
                if !out.stderr.is_empty() {
                    let s = String::from_utf8_lossy(&out.stderr);
                    if s.contains("duration") {
                        return (
                            StatusCode::UNPROCESSABLE_ENTITY,
                            Json(json!({ "error": "Video exceeds 60s import limit" })),
                        );
                    }
                }
                "Could not extract media from URL (unsupported link or >60s)"
            }
        };
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({ "error": detail })),
        );
    };

    let read_bytes = tokio::fs::read(&file_path).await;
    let _ = tokio::fs::remove_file(&file_path).await;

    // Clean up any leftover partial files with the same prefix
    if let Ok(mut entries) = tokio::fs::read_dir(&tmp_dir).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            if entry.file_name().to_string_lossy().starts_with(&id) {
                let _ = tokio::fs::remove_file(entry.path()).await;
            }
        }
    }

    match read_bytes {
        Ok(bytes) => {
            let final_bytes = if req.normalize_audio {
                if let Some(kind) = infer::get(&bytes) {
                    if let Some((ext, media_kind)) = allowed_media_info(kind.mime_type()) {
                        try_normalize_audio(&state, &bytes, ext, media_kind)
                            .await
                            .unwrap_or(bytes)
                    } else {
                        bytes
                    }
                } else {
                    bytes
                }
            } else {
                bytes
            };
            store_validated_media(
                &state,
                &user.id,
                final_bytes,
                req.title,
                tags_field,
                &url_fallback_name,
            )
            .await
        }
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to read imported media" })),
        ),
    }
}

async fn fetch_meme_by_hash(
    state: &AppState,
    hash: &str,
    user_id: &str,
) -> Result<Option<MemeQueryRow>, sqlx::Error> {
    sqlx::query_as::<_, MemeQueryRow>(
        "SELECT m.id, m.hash, m.ext, m.mime_type, m.media_kind, m.size_bytes, m.title, m.tags,
                m.uploaded_by, u.display_name AS uploader_name,
                CASE WHEN f.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite,
                m.has_thumb,
                (SELECT COUNT(*) FROM deliveries d WHERE d.meme_id = m.id) AS delivery_count,
                m.created_at
         FROM memes m
         INNER JOIN users u ON u.id = m.uploaded_by
         LEFT JOIN favorites f ON f.meme_id = m.id AND f.user_id = ?
         WHERE m.hash = ?",
    )
    .bind(user_id)
    .bind(hash)
    .fetch_optional(&state.db)
    .await
}

async fn fetch_meme_by_id(
    state: &AppState,
    meme_id: &str,
    user_id: &str,
) -> Result<Option<MemeQueryRow>, sqlx::Error> {
    sqlx::query_as::<_, MemeQueryRow>(
        "SELECT m.id, m.hash, m.ext, m.mime_type, m.media_kind, m.size_bytes, m.title, m.tags,
                m.uploaded_by, u.display_name AS uploader_name,
                CASE WHEN f.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite,
                m.has_thumb,
                (SELECT COUNT(*) FROM deliveries d WHERE d.meme_id = m.id) AS delivery_count,
                m.created_at
         FROM memes m
         INNER JOIN users u ON u.id = m.uploaded_by
         LEFT JOIN favorites f ON f.meme_id = m.id AND f.user_id = ?
         WHERE m.id = ?",
    )
    .bind(user_id)
    .bind(meme_id)
    .fetch_optional(&state.db)
    .await
}

pub async fn list_memes(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<MemeListQuery>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let rows = sqlx::query_as::<_, MemeQueryRow>(
        "SELECT m.id, m.hash, m.ext, m.mime_type, m.media_kind, m.size_bytes, m.title, m.tags,
                m.uploaded_by, u.display_name AS uploader_name,
                CASE WHEN f.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite,
                m.has_thumb,
                (SELECT COUNT(*) FROM deliveries d WHERE d.meme_id = m.id) AS delivery_count,
                m.created_at
         FROM memes m
         INNER JOIN users u ON u.id = m.uploaded_by
         LEFT JOIN favorites f ON f.meme_id = m.id AND f.user_id = ?
         ORDER BY m.created_at DESC",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await;

    let search = query
        .q
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .unwrap_or_default();
    let kind_filter = query
        .kind
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty() && s != "all");
    let fav_only = query.favorites.unwrap_or(false);

    match rows {
        Ok(list) => {
            let memes: Vec<_> = list
                .into_iter()
                .filter(|m| {
                    if fav_only && m.is_favorite == 0 {
                        return false;
                    }
                    if let Some(ref k) = kind_filter {
                        if &m.media_kind != k {
                            return false;
                        }
                    }
                    if !search.is_empty() {
                        let hay =
                            format!("{} {} {}", m.title, m.tags, m.uploader_name).to_lowercase();
                        if !hay.contains(&search) {
                            return false;
                        }
                    }
                    true
                })
                .map(MemeQueryRow::into_public)
                .collect();

            (StatusCode::OK, Json(json!({ "memes": memes })))
        }
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Database error" })),
        ),
    }
}

pub async fn patch_meme(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(req): Json<PatchMemeRequest>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let existing = match fetch_meme_by_id(&state, &id, &user.id).await {
        Ok(Some(m)) => m,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Meme not found" })),
            )
        }
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Database error" })),
            )
        }
    };

    if existing.uploaded_by != user.id && user.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Not allowed to edit this meme" })),
        );
    }

    let new_title = req
        .title
        .as_deref()
        .map(|s| sanitize_text(s, 80))
        .filter(|s| !s.is_empty())
        .unwrap_or(existing.title);
    let new_tags = req
        .tags
        .as_deref()
        .map(|s| sanitize_text(s, 160))
        .unwrap_or(existing.tags);

    if sqlx::query("UPDATE memes SET title = ?, tags = ? WHERE id = ?")
        .bind(&new_title)
        .bind(&new_tags)
        .bind(&id)
        .execute(&state.db)
        .await
        .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to update meme" })),
        );
    }

    match fetch_meme_by_id(&state, &id, &user.id).await {
        Ok(Some(updated)) => {
            state.hub.broadcast_global(&WsEvent::MemesUpdated).await;
            (StatusCode::OK, Json(json!({ "meme": updated.into_public() })))
        }
        _ => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Database error" })),
        ),
    }
}

pub async fn toggle_favorite(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let exists: Option<(i64,)> = match sqlx::query_as("SELECT 1 FROM memes WHERE id = ?")
        .bind(&id)
        .fetch_optional(&state.db)
        .await
    {
        Ok(v) => v,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Database error" })),
            )
        }
    };

    if exists.is_none() {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Meme not found" })),
        );
    }

    let fav: Option<(i64,)> =
        sqlx::query_as("SELECT 1 FROM favorites WHERE user_id = ? AND meme_id = ?")
            .bind(&user.id)
            .bind(&id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();

    let is_favorite = if fav.is_some() {
        let _ = sqlx::query("DELETE FROM favorites WHERE user_id = ? AND meme_id = ?")
            .bind(&user.id)
            .bind(&id)
            .execute(&state.db)
            .await;
        false
    } else {
        let _ = sqlx::query("INSERT INTO favorites (user_id, meme_id) VALUES (?, ?)")
            .bind(&user.id)
            .bind(&id)
            .execute(&state.db)
            .await;
        true
    };

    (StatusCode::OK, Json(json!({ "is_favorite": is_favorite })))
}

pub async fn delete_meme(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let existing = match fetch_meme_by_id(&state, &id, &user.id).await {
        Ok(Some(m)) => m,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Meme not found" })),
            )
        }
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Database error" })),
            )
        }
    };

    if existing.uploaded_by != user.id && user.is_admin == 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Not allowed to delete this meme" })),
        );
    }

    if sqlx::query("DELETE FROM memes WHERE id = ?")
        .bind(&id)
        .execute(&state.db)
        .await
        .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to delete meme" })),
        );
    }

    let still_used: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM memes WHERE hash = ?")
        .bind(&existing.hash)
        .fetch_one(&state.db)
        .await
        .unwrap_or((0,));

    if still_used.0 == 0 {
        let path = state
            .media_dir
            .join(format!("{}.{}", existing.hash, existing.ext));
        let _ = tokio::fs::remove_file(path).await;
        let thumb_path = state.media_dir.join(format!("{}.thumb.jpg", existing.hash));
        let _ = tokio::fs::remove_file(thumb_path).await;
    }

    state.hub.broadcast_global(&WsEvent::MemesUpdated).await;

    (StatusCode::OK, Json(json!({ "ok": true })))
}

pub async fn serve_media(
    State(state): State<AppState>,
    Path(hash): Path<String>,
    req: Request<Body>,
) -> Response {
    if !hash.chars().all(|c| c.is_ascii_hexdigit()) {
        return (StatusCode::BAD_REQUEST, "Invalid media hash").into_response();
    }

    let row: Option<(String, String)> =
        match sqlx::query_as("SELECT ext, mime_type FROM memes WHERE hash = ? LIMIT 1")
            .bind(&hash)
            .fetch_optional(&state.db)
            .await
        {
            Ok(v) => v,
            Err(_) => return (StatusCode::INTERNAL_SERVER_ERROR, "Database error").into_response(),
        };

    let Some((ext, mime_type)) = row else {
        return (StatusCode::NOT_FOUND, "Media not found").into_response();
    };

    let path = state.media_dir.join(format!("{}.{}", hash, ext));
    if !path.exists() {
        return (StatusCode::NOT_FOUND, "Media file missing").into_response();
    }

    let service = ServeFile::new(path);
    match service.oneshot(req).await {
        Ok(res) => {
            let mut response = res.into_response();
            response.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("public, max-age=31536000, immutable"),
            );
            response.headers_mut().insert(
                header::X_CONTENT_TYPE_OPTIONS,
                HeaderValue::from_static("nosniff"),
            );
            if let Ok(val) = HeaderValue::from_str(&format!("inline; filename=\"{}.{}\"", hash, ext))
            {
                response
                    .headers_mut()
                    .insert(header::CONTENT_DISPOSITION, val);
            }
            if let Ok(val) = HeaderValue::from_str(&mime_type) {
                response.headers_mut().insert(header::CONTENT_TYPE, val);
            }
            response
        }
        Err(_) => (StatusCode::INTERNAL_SERVER_ERROR, "Failed to serve media").into_response(),
    }
}

pub async fn serve_media_thumb(
    State(state): State<AppState>,
    Path(hash): Path<String>,
    req: Request<Body>,
) -> Response {
    if !hash.chars().all(|c| c.is_ascii_hexdigit()) {
        return (StatusCode::BAD_REQUEST, "Invalid media hash").into_response();
    }

    let path = state.media_dir.join(format!("{}.thumb.jpg", hash));
    if !path.exists() {
        return (StatusCode::NOT_FOUND, "Thumbnail not found").into_response();
    }

    let service = ServeFile::new(path);
    match service.oneshot(req).await {
        Ok(res) => {
            let mut response = res.into_response();
            response.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("public, max-age=31536000, immutable"),
            );
            response.headers_mut().insert(
                header::X_CONTENT_TYPE_OPTIONS,
                HeaderValue::from_static("nosniff"),
            );
            response.headers_mut().insert(
                header::CONTENT_TYPE,
                HeaderValue::from_static("image/jpeg"),
            );
            response
        }
        Err(_) => (StatusCode::INTERNAL_SERVER_ERROR, "Failed to serve thumbnail").into_response(),
    }
}

pub async fn create_snipe(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateSnipeRequest>,
) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    if !state
        .limiter
        .check(&format!("snipe:{}", user.id), 30, Duration::from_secs(60))
    {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({ "error": "Slow down! Snipe rate limit reached." })),
        );
    }

    let meme = match fetch_meme_by_id(&state, &req.meme_id, &user.id).await {
        Ok(Some(m)) => m,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Meme not found" })),
            )
        }
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": "Database error" })),
            )
        }
    };

    let mut target_name: Option<String> = None;
    let mut target_room_name: Option<String> = None;

    let target_user_id = req
        .target_user_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let target_room_id = if target_user_id.is_some() {
        None
    } else {
        req.target_room_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    };

    let mut room_member_ids: Vec<String> = Vec::new();

    let blockers: HashSet<String> =
        sqlx::query_as::<_, (String,)>("SELECT blocker_id FROM user_blocks WHERE blocked_id = ?")
            .bind(&user.id)
            .fetch_all(&state.db)
            .await
            .map(|rows| rows.into_iter().map(|(id,)| id).collect())
            .unwrap_or_default();

    if let Some(ref tid) = target_user_id {
        let target: Option<(String, i64)> =
            match sqlx::query_as("SELECT display_name, dnd FROM users WHERE id = ?")
                .bind(tid)
                .fetch_optional(&state.db)
                .await
            {
                Ok(v) => v,
                Err(_) => {
                    return (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        Json(json!({ "error": "Database error" })),
                    )
                }
            };
        let Some((name, dnd_flag)) = target else {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Target user not found" })),
            );
        };
        if tid != &user.id && blockers.contains(tid) {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({ "error": "This user has blocked snipes from you" })),
            );
        }
        if tid != &user.id && (dnd_flag != 0 || state.hub.is_effectively_dnd(tid).await) {
            return (
                StatusCode::CONFLICT,
                Json(json!({
                    "error": format!("{} is in Do Not Disturb mode", name)
                })),
            );
        }
        target_name = Some(name);
    } else if let Some(ref rid) = target_room_id {
        let room: Option<(String,)> = match sqlx::query_as("SELECT name FROM rooms WHERE id = ?")
            .bind(rid)
            .fetch_optional(&state.db)
            .await
        {
            Ok(v) => v,
            Err(_) => {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({ "error": "Database error" })),
                )
            }
        };
        let Some((name,)) = room else {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Target squad not found" })),
            );
        };
        target_room_name = Some(name);
        room_member_ids =
            sqlx::query_as::<_, (String,)>("SELECT user_id FROM room_members WHERE room_id = ?")
                .bind(rid)
                .fetch_all(&state.db)
                .await
                .map(|rows| rows.into_iter().map(|(id,)| id).collect())
                .unwrap_or_default();
        if !room_member_ids.contains(&user.id) && user.is_admin == 0 {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({ "error": "You are not a member of this squad" })),
            );
        }
    }

    let id = Uuid::new_v4().to_string();
    let caption = sanitize_text(req.caption.as_deref().unwrap_or(""), 120);
    let volume = req.volume.unwrap_or(1.0).clamp(0.0, 1.0) as f64;
    let now = Utc::now().to_rfc3339();

    if sqlx::query(
        "INSERT INTO deliveries (id, meme_id, sender_id, target_user_id, target_room_id, caption, volume, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&meme.id)
    .bind(&user.id)
    .bind(&target_user_id)
    .bind(&target_room_id)
    .bind(&caption)
    .bind(volume)
    .bind(&now)
    .execute(&state.db)
    .await
    .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Failed to record snipe" })),
        );
    }

    let delivery = DeliveryPublic {
        id,
        meme_id: meme.id,
        media_url: format!("/api/media/{}", meme.hash),
        meme_title: meme.title,
        media_kind: meme.media_kind,
        mime_type: meme.mime_type,
        sender_id: user.id.clone(),
        sender_name: user.display_name.clone(),
        target_user_id: target_user_id.clone(),
        target_name,
        target_room_id: target_room_id.clone(),
        target_room_name,
        caption,
        volume,
        created_at: now,
    };

    let event = WsEvent::Snipe {
        delivery: delivery.clone(),
    };

    let delivered_count = if let Some(ref tid) = target_user_id {
        let is_self_test = tid == &user.id;
        state
            .hub
            .send_snipe_to_user(tid, &event, is_self_test)
            .await
    } else if target_room_id.is_some() {
        let mut count = 0usize;
        let only_self = room_member_ids.len() == 1 && room_member_ids[0] == user.id;
        for member_id in room_member_ids {
            if !only_self
                && (member_id == user.id
                    || blockers.contains(&member_id)
                    || state.hub.is_effectively_dnd(&member_id).await)
            {
                continue;
            }
            if state
                .hub
                .send_snipe_to_user(&member_id, &event, only_self)
                .await
                > 0
            {
                count += 1;
            }
        }
        count
    } else {
        let mut exclude = blockers;
        exclude.insert(user.id.clone());
        state
            .hub
            .broadcast_event_filtered(&event, &exclude, true)
            .await
    };

    (
        StatusCode::CREATED,
        Json(json!({
            "delivery": delivery,
            "delivered_to_online_count": delivered_count
        })),
    )
}

pub async fn list_snipes(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    let (_token, user) = match require_auth(&state, &headers).await {
        Ok(v) => v,
        Err(e) => return e,
    };

    let rows = sqlx::query_as::<_, DeliveryQueryRow>(
        "SELECT d.id, d.meme_id, m.hash AS meme_hash, m.title AS meme_title,
                m.media_kind AS meme_kind, m.mime_type,
                d.sender_id, s.display_name AS sender_name,
                d.target_user_id, t.display_name AS target_name,
                d.target_room_id, r.name AS target_room_name,
                d.caption, d.volume, d.created_at
         FROM deliveries d
         INNER JOIN memes m ON m.id = d.meme_id
         INNER JOIN users s ON s.id = d.sender_id
         LEFT JOIN users t ON t.id = d.target_user_id
         LEFT JOIN rooms r ON r.id = d.target_room_id
         WHERE (
                d.target_user_id = ?
                OR (d.target_user_id IS NULL AND d.target_room_id IS NULL)
                OR d.sender_id = ?
                OR (d.target_room_id IS NOT NULL AND EXISTS (
                    SELECT 1 FROM room_members rm WHERE rm.room_id = d.target_room_id AND rm.user_id = ?
                ))
            )
            AND NOT EXISTS (
                SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = ? AND ub.blocked_id = d.sender_id
            )
         ORDER BY d.created_at DESC
         LIMIT 50",
    )
    .bind(&user.id)
    .bind(&user.id)
    .bind(&user.id)
    .bind(&user.id)
    .fetch_all(&state.db)
    .await;

    match rows {
        Ok(list) => {
            let deliveries: Vec<_> = list.into_iter().map(DeliveryQueryRow::into_public).collect();
            (StatusCode::OK, Json(json!({ "deliveries": deliveries })))
        }
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "Database error" })),
        ),
    }
}
