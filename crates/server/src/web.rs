//! The two web apps, built by Vite and embedded in the executable.
use axum::body::Body;
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use rust_embed::{EmbeddedFile, RustEmbed};

#[derive(RustEmbed)]
#[folder = "../../web/scan/dist"]
struct Scan;

#[derive(RustEmbed)]
#[folder = "../../web/studio/dist"]
struct Studio;

/// What other people need to make works, put together by tools/kit.mjs.
#[derive(RustEmbed)]
#[folder = "../../web/kit/dist"]
struct Kit;

fn respond(path: &str, f: EmbeddedFile) -> Response {
    // Vite puts a content hash into everything under assets/.
    let cache = if path.starts_with("assets/") { "public, max-age=31536000, immutable" } else { "no-cache, no-transform" };
    let etag = format!("\"{}\"", hex::encode(&f.metadata.sha256_hash()[..12]));
    let head = [
        (header::CONTENT_TYPE, f.metadata.mimetype().to_string()),
        (header::CACHE_CONTROL, cache.to_string()),
        (header::ETAG, etag),
    ];
    (head, Body::from(f.data)).into_response()
}

fn not_built() -> Response {
    (StatusCode::SERVICE_UNAVAILABLE, "網頁尚未建置，請先執行 build.bat").into_response()
}

pub fn scan_file(path: &str) -> Option<Response> {
    Scan::get(path).filter(|_| path != "index.html").map(|f| respond(path, f))
}

/// The scanner page with `head` (title and link-preview tags) filled in.
pub fn scan_page(status: StatusCode, head: &str) -> Response {
    let Some(f) = Scan::get("index.html") else { return not_built() };
    let html = String::from_utf8_lossy(&f.data).replace("<!--head-->", head);
    let headers = [(header::CONTENT_TYPE, "text/html; charset=utf-8"), (header::CACHE_CONTROL, "no-cache, no-transform")];
    (status, headers, html).into_response()
}

pub fn studio(path: &str) -> Response {
    match Studio::get(path) {
        Some(f) if !path.is_empty() => respond(path, f),
        _ => Studio::get("index.html").map(|f| respond("index.html", f)).unwrap_or_else(not_built),
    }
}

pub fn kit(name: &str) -> Response {
    let Some(f) = Kit::get(name) else { return not_built() };
    let mut r = respond(name, f);
    if let Ok(v) = HeaderValue::from_str(&format!("attachment; filename=\"{name}\"")) {
        r.headers_mut().insert(header::CONTENT_DISPOSITION, v);
    }
    r
}

/// Adds the headers every page of a site shares.
pub fn secure(mut r: Response, csp: &HeaderValue, camera: bool) -> Response {
    let h = r.headers_mut();
    h.insert(header::CONTENT_SECURITY_POLICY, csp.clone());
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    h.insert(header::REFERRER_POLICY, HeaderValue::from_static("strict-origin-when-cross-origin"));
    let policy = if camera { "camera=(self), microphone=(), geolocation=()" } else { "camera=(), microphone=(), geolocation=()" };
    h.insert("permissions-policy", HeaderValue::from_static(policy));
    r
}

pub fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}
