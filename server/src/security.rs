use std::{
    collections::{HashMap, VecDeque},
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use axum::{
    extract::{ConnectInfo, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

use crate::AppState;

#[derive(Clone, Default)]
pub struct RateLimiter {
    buckets: Arc<Mutex<HashMap<String, VecDeque<Instant>>>>,
}

impl RateLimiter {
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns `true` if request is allowed, `false` if rate-limited.
    pub fn check(&self, key: &str, max_hits: usize, window: Duration) -> bool {
        let now = Instant::now();
        let cutoff = now.checked_sub(window).unwrap_or(now);
        let Ok(mut map) = self.buckets.lock() else {
            return true;
        };

        // Periodically prune stale keys to keep memory bounded
        if map.len() > 2048 {
            map.retain(|_, q| q.back().map(|t| *t >= cutoff).unwrap_or(false));
        }

        let bucket = map.entry(key.to_string()).or_default();
        while let Some(&front) = bucket.front() {
            if front < cutoff {
                bucket.pop_front();
            } else {
                break;
            }
        }

        if bucket.len() >= max_hits {
            return false;
        }
        bucket.push_back(now);
        true
    }

    /// Returns `true` if the key has already reached `max_hits` within `window` without recording a hit.
    pub fn is_limited(&self, key: &str, max_hits: usize, window: Duration) -> bool {
        let now = Instant::now();
        let cutoff = now.checked_sub(window).unwrap_or(now);
        let Ok(mut map) = self.buckets.lock() else {
            return false;
        };
        let Some(bucket) = map.get_mut(key) else {
            return false;
        };
        while let Some(&front) = bucket.front() {
            if front < cutoff {
                bucket.pop_front();
            } else {
                break;
            }
        }
        bucket.len() >= max_hits
    }

    /// Records a single hit for `key` and prunes hits older than `window`.
    pub fn record(&self, key: &str, window: Duration) {
        let now = Instant::now();
        let cutoff = now.checked_sub(window).unwrap_or(now);
        let Ok(mut map) = self.buckets.lock() else {
            return;
        };
        if map.len() > 2048 {
            map.retain(|_, q| q.back().map(|t| *t >= cutoff).unwrap_or(false));
        }
        let bucket = map.entry(key.to_string()).or_default();
        while let Some(&front) = bucket.front() {
            if front < cutoff {
                bucket.pop_front();
            } else {
                break;
            }
        }
        bucket.push_back(now);
    }
}

/// Trusts proxy IP headers only when peer is loopback (behind local Caddy).
pub fn extract_client_ip(headers: &HeaderMap, peer: SocketAddr) -> String {
    if peer.ip().is_loopback() {
        if let Some(real_ip) = headers
            .get("x-real-ip")
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return real_ip.to_string();
        }
        if let Some(fwd) = headers
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.split(',').next())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return fwd.to_string();
        }
    }
    peer.ip().to_string()
}

/// Strips ASCII control characters and limits length.
pub fn sanitize_text(input: &str, max_chars: usize) -> String {
    input
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(max_chars)
        .collect()
}

pub async fn global_rate_limit_middleware(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Response {
    let ip = req
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ci| extract_client_ip(req.headers(), ci.0))
        .unwrap_or_else(|| "unknown".to_string());

    if !state
        .limiter
        .check(&format!("api:{}", ip), 150, Duration::from_secs(60))
    {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({ "error": "Too many requests. Please slow down." })),
        )
            .into_response();
    }

    next.run(req).await
}

pub async fn security_headers_middleware(req: Request, next: Next) -> Response {
    let mut res = next.run(req).await;
    let headers = res.headers_mut();
    headers
        .entry("x-content-type-options")
        .or_insert_with(|| HeaderValue::from_static("nosniff"));
    headers
        .entry("x-frame-options")
        .or_insert_with(|| HeaderValue::from_static("DENY"));
    headers
        .entry("referrer-policy")
        .or_insert_with(|| HeaderValue::from_static("no-referrer"));
    headers
        .entry("permissions-policy")
        .or_insert_with(|| HeaderValue::from_static("camera=(), microphone=(), geolocation=()"));
    headers
        .entry("strict-transport-security")
        .or_insert_with(|| HeaderValue::from_static("max-age=31536000; includeSubDomains"));
    headers
        .entry("content-security-policy")
        .or_insert_with(|| {
            HeaderValue::from_static(
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' ws: wss: https: http:; frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
            )
        });
    res
}
