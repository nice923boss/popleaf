//! Files phones fetch ahead of time and keep.
//!
//! Addresses name the content, so a new version of a work costs visitors only
//! the files that changed. They end in `.bin` because Cloudflare picks what to
//! keep at its edge by extension and leaves out models: this way one computer
//! sends a file once per region instead of once per phone.
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use axum::body::{Body, Bytes, HttpBody};
use axum::extract::{Path, Request, State};
use axum::http::{header, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

use crate::error::{ApiError, Result};
use crate::public::send_blob;
use crate::serve::App;

/// Files sent at the same time to phones that are only stocking up.
const LANES: usize = 16;
/// How long a phone stands in line before it is asked to come back.
const PATIENCE: Duration = Duration::from_secs(20);
/// Marks a request nobody is waiting in front of.
const AHEAD: HeaderName = HeaderName::from_static("x-ahead");

/// First come, first served. A visitor looking at a picture never stands in it.
pub struct Line(Arc<Semaphore>);

impl Default for Line {
    fn default() -> Self {
        Self(Arc::new(Semaphore::new(LANES)))
    }
}

impl Line {
    async fn enter(&self) -> Option<OwnedSemaphorePermit> {
        tokio::time::timeout(PATIENCE, self.0.clone().acquire_owned()).await.ok()?.ok()
    }
}

/// A body that keeps its place until the last byte has left.
struct Held {
    body: Body,
    _place: OwnedSemaphorePermit,
}

impl HttpBody for Held {
    type Data = Bytes;
    type Error = axum::Error;

    fn poll_frame(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<std::result::Result<http_body::Frame<Bytes>, axum::Error>>> {
        Pin::new(&mut self.body).poll_frame(cx)
    }

    fn is_end_stream(&self) -> bool {
        self.body.is_end_stream()
    }

    fn size_hint(&self) -> http_body::SizeHint {
        self.body.size_hint()
    }
}

fn come_back() -> Response {
    let headers = [(header::RETRY_AFTER, "4"), (header::CACHE_CONTROL, "no-store")];
    (StatusCode::SERVICE_UNAVAILABLE, headers, "busy").into_response()
}

/// `/d/{hash}.bin`: only files of works that are public right now.
pub async fn file(State(app): State<Arc<App>>, Path(name): Path<String>, req: Request) -> Result<Response> {
    let hash = name.strip_suffix(".bin").filter(|h| app.live().offers(h));
    let hash = hash.ok_or_else(|| ApiError::missing("這個檔案"))?;
    let place = if req.headers().contains_key(AHEAD) {
        match app.line.enter().await {
            Some(p) => Some(p),
            None => return Ok(come_back()),
        }
    } else {
        None
    };
    let mut r = send_blob(&app, hash, &mime_guess::mime::APPLICATION_OCTET_STREAM, req).await;
    let h = r.headers_mut();
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=31536000, immutable"));
    h.insert("cdn-cache-control", HeaderValue::from_static("public, max-age=300"));
    Ok(match place {
        Some(place) => r.map(|body| Body::new(Held { body, _place: place })),
        None => r,
    })
}
