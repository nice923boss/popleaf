//! The site visitors reach through the tunnel. Read-only apart from anonymous
//! counters: nothing here can change a work.
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;

use axum::extract::{ConnectInfo, DefaultBodyLimit, Path, Query, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tower::ServiceExt;
use tower_http::services::ServeFile;
use ts_rs::TS;

use crate::downloads;
use crate::error::{ApiError, Result};
use crate::package::Scene;
use crate::serve::App;
use crate::web;
use crate::works::{self, LiveWork, Version};

/// Works whose targets the front page's scanner loads.
const SCAN_ALL_LIMIT: usize = 24;

/// What the scanner needs to recognise pictures and play their scenes.
#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "public.ts")]
pub struct ScanSet {
    pub title: String,
    pub text: String,
    pub works: Vec<ScanWork>,
}

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "public.ts")]
pub struct ScanWork {
    pub key: String,
    /// Prefix of every file address of this work.
    pub base: String,
    /// Left out whenever knowing it would give away what there is to find.
    pub about: Option<About>,
    pub scene: Scene,
    pub targets: Vec<ScanTarget>,
    #[ts(type = "number")]
    pub bytes: u64,
    /// What to fetch ahead of time. Empty in a preview.
    pub files: Vec<ScanFile>,
}

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "public.ts")]
pub struct ScanFile {
    pub path: String,
    /// Names the content: served at `/d/{hash}.bin`.
    pub hash: String,
    #[ts(type = "number")]
    pub size: u64,
}

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "public.ts")]
pub struct About {
    pub slug: String,
    pub title: String,
    pub description: String,
    pub credit: Option<String>,
    pub cover: Option<String>,
}

/// What a visitor learns once the picture has been found.
#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "public.ts")]
pub struct Found {
    pub title: String,
    pub credit: Option<String>,
}

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "public.ts")]
pub struct ScanTarget {
    pub id: String,
    pub label: Option<String>,
    /// Height divided by width.
    pub aspect: f32,
    pub width_mm: f32,
    /// Compiled tracker data.
    pub data: String,
    /// The picture itself, when the owner made it public.
    pub picture: Option<String>,
    /// A small copy: an address when public, the image itself in a preview.
    pub thumb: Option<String>,
}

fn base(v: &Version) -> String {
    format!("/f/{}/", v.key)
}

fn cover(v: &Version) -> Option<String> {
    v.content.cover.as_ref().map(|_| format!("{}~/cover.jpg", base(v)))
}

fn encode_path(p: &str) -> String {
    use percent_encoding::{utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
    const KEEP: &AsciiSet = &NON_ALPHANUMERIC.remove(b'/').remove(b'.').remove(b'-').remove(b'_');
    utf8_percent_encode(p, KEEP).to_string()
}

/// Whether visitors may know about a work before they find it: only when its
/// owner lets them download the picture.
fn is_open(v: &Version) -> bool {
    v.content.manifest.targets.iter().any(|t| t.public)
}

/// `open` adds names and pictures, for pages about this one work.
fn scan_work(slug: &str, v: &Version, open: bool) -> ScanWork {
    let (c, m, base) = (&v.content, &v.content.manifest, base(v));
    let targets = m
        .targets
        .iter()
        .filter_map(|t| {
            let data = c.targets.iter().find(|d| d.id == t.id)?;
            let shown = open && t.public;
            Some(ScanTarget {
                id: t.id.clone(),
                label: t.label.clone().filter(|_| open),
                aspect: data.aspect,
                width_mm: t.width_mm,
                data: format!("{base}~/{}.plf", t.id),
                picture: shown.then(|| format!("{base}{}", encode_path(&t.image))),
                thumb: shown.then(|| format!("{base}~/{}.jpg", t.id)),
            })
        })
        .collect();
    let about = open.then(|| About {
        slug: slug.to_string(),
        title: m.title.clone(),
        description: m.description.clone(),
        credit: m.credit.clone(),
        cover: cover(v),
    });
    ScanWork { key: v.key.clone(), about, scene: m.scene.clone(), bytes: c.report.bytes, targets, base, files: files(v) }
}

/// Everything a scene may ask for, and what its pictures are recognised by.
/// Printed pictures and the gallery cover are not part of the scene.
pub fn files(v: &Version) -> Vec<ScanFile> {
    let (c, m) = (&v.content, &v.content.manifest);
    let printed = |p: &str| m.cover.as_deref() == Some(p) || m.targets.iter().any(|t| t.image == p);
    let known = c.targets.iter().map(|t| (format!("~/{}.plf", t.id), t.plf.clone(), t.plf_size));
    let scene = c.files.iter().filter(|(p, _)| !printed(p) && v.blob(p).is_some());
    let scene = scene.map(|(p, f)| (p.clone(), f.hash.clone(), f.size));
    // The table under a scene without a camera.
    let table = c.targets.iter().filter(|t| v.shows(&t.id)).map(|t| (format!("~/{}.jpg", t.id), t.thumb.clone(), t.thumb_size));
    known.chain(table).chain(scene).map(|(path, hash, size)| ScanFile { path, hash, size }).collect()
}

fn inline_jpeg(app: &App, hash: &str) -> Option<String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let bytes = std::fs::read(app.store.path(hash)).ok()?;
    Some(format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes)))
}

#[derive(Deserialize)]
struct Scope {
    work: Option<String>,
    collection: Option<String>,
    preview: Option<String>,
}

async fn scan(State(app): State<Arc<App>>, Query(q): Query<Scope>) -> Result<Json<ScanSet>> {
    let live = app.live();
    let hidden = |list: Vec<&LiveWork>| list.into_iter().map(|w| scan_work(&w.slug, &w.version, false)).collect();
    let site = app.site();
    let set = match q {
        Scope { work: Some(slug), preview: Some(token), .. } => {
            let v = works::preview_version(&app.db.lock(), &slug, &token)?;
            let expired = "預覽連結已過期，請在後台重新產生";
            let v = v.ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, "preview_expired", expired))?;
            let m = &v.content.manifest;
            let mut work = scan_work(&slug, &v, true);
            // The owner is looking: pictures kept from the public travel inside
            // this answer, so that no address ever serves them.
            for t in work.targets.iter_mut().filter(|t| t.thumb.is_none()) {
                t.thumb = v.content.targets.iter().find(|d| d.id == t.id).and_then(|d| inline_jpeg(&app, &d.thumb));
            }
            // Drafts change all the time; they are not worth keeping on a phone.
            work.files.clear();
            ScanSet { title: m.title.clone(), text: m.description.clone(), works: vec![work] }
        }
        Scope { work: Some(slug), .. } => {
            let w = live.work(&slug).ok_or_else(|| ApiError::missing("這個作品，可能已經下架"))?;
            let m = &w.version.content.manifest;
            if is_open(&w.version) {
                ScanSet { title: m.title.clone(), text: m.description.clone(), works: vec![scan_work(&slug, &w.version, true)] }
            } else {
                ScanSet { title: site.title, text: site.tagline, works: hidden(vec![w]) }
            }
        }
        Scope { collection: Some(slug), .. } => {
            let c = live.collections.iter().find(|c| c.slug == slug).ok_or_else(|| ApiError::missing("這個場域"))?;
            let of = |w: &&LiveWork| w.version.content.manifest.collection.as_ref() == Some(&slug);
            ScanSet { title: c.title.clone(), text: c.description.clone(), works: hidden(live.works.iter().filter(of).collect()) }
        }
        _ => {
            let listed = live.works.iter().filter(|w| w.listed).take(SCAN_ALL_LIMIT).collect();
            ScanSet { title: site.title, text: site.tagline, works: hidden(listed) }
        }
    };
    Ok(Json(set))
}

/// The name of a work, asked for after its picture has been found.
async fn found(State(app): State<Arc<App>>, Path(key): Path<String>) -> Result<Json<Found>> {
    let live = app.live();
    let w = live.by_key(&key).ok_or_else(|| ApiError::missing("這個作品"))?;
    let m = &w.version.content.manifest;
    Ok(Json(Found { title: m.title.clone(), credit: m.credit.clone() }))
}

pub async fn send_blob(app: &App, hash: &str, mime: &mime_guess::Mime, req: Request) -> Response {
    let blob = app.store.path(hash);
    // Media is fetched in ranges and never has a gzip copy.
    let service = if app.store.gz_path(hash).exists() {
        ServeFile::new_with_mime(blob, mime).precompressed_gzip()
    } else {
        ServeFile::new_with_mime(blob, mime)
    };
    match service.oneshot(req).await {
        Ok(r) => r.map(axum::body::Body::new),
        Err(never) => match never {},
    }
}

/// Files of a version. Its key changes with every upload, so browsers may keep
/// them forever; Cloudflare re-checks every few minutes, so taking a work down
/// takes effect there too.
async fn file(State(app): State<Arc<App>>, Path((key, path)): Path<(String, String)>, req: Request) -> Result<Response> {
    let live = app.live();
    let (hash, public) = match live.by_key(&key) {
        Some(w) => (w.version.blob(&path).map(str::to_string), true),
        None => {
            let v = works::previewed_by_key(&app.db.lock(), &key)?;
            (v.and_then(|v| v.blob(&path).map(str::to_string)), false)
        }
    };
    let hash = hash.ok_or_else(|| ApiError::missing("這個檔案"))?;
    let mime = match path.rsplit('.').next() {
        Some("glb") => "model/gltf-binary".parse().ok(),
        Some("plf") => "application/octet-stream".parse().ok(),
        _ => None,
    };
    let mime = mime.unwrap_or_else(|| mime_guess::from_path(&path).first_or_octet_stream());
    let mut r = send_blob(&app, &hash, &mime, req).await;
    let h = r.headers_mut();
    let cache = if public { "public, max-age=31536000, immutable" } else { "private, max-age=3600" };
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    if public {
        h.insert("cdn-cache-control", HeaderValue::from_static("public, max-age=300"));
    }
    Ok(r)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Event {
    key: String,
    event: String,
}

const EVENTS: [&str; 5] = ["open", "found", "finish", "photo", "video"];

/// Requests per visitor and minute, kept in memory only.
#[derive(Default)]
pub struct Limiter(Mutex<(i64, HashMap<String, u32>)>);

impl Limiter {
    fn allow(&self, who: String, limit: u32) -> bool {
        let minute = crate::db::now() / 60;
        let mut s = self.0.lock();
        if s.0 != minute {
            *s = (minute, HashMap::new());
        }
        let n = s.1.entry(who).or_insert(0);
        *n += 1;
        *n <= limit
    }
}

async fn event(
    State(app): State<Arc<App>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(e): Json<Event>,
) -> Result<StatusCode> {
    let visitor = headers.get("cf-connecting-ip").and_then(|v| v.to_str().ok()).map(str::to_string);
    if !app.limiter.allow(visitor.unwrap_or_else(|| peer.ip().to_string()), 60) {
        return Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, "slow_down", "請求太頻繁"));
    }
    // Previews do not count.
    if let Some(w) = app.live().by_key(&e.key).filter(|_| EVENTS.contains(&e.event.as_str())) {
        works::count(&app.db.lock(), w.version.work_id, &e.event)?;
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct QrPath {
    path: String,
}

/// QR code for one of this site's own pages.
async fn qr(State(app): State<Arc<App>>, Query(q): Query<QrPath>) -> Result<Response> {
    if !q.path.starts_with('/') || q.path.starts_with("//") || q.path.len() > 200 {
        return Err(ApiError::bad("路徑不正確"));
    }
    qr_svg(&format!("{}{}", app.public_url(), q.path))
}

pub fn qr_svg(text: &str) -> Result<Response> {
    let code = qrcode::QrCode::with_error_correction_level(text, qrcode::EcLevel::M)
        .map_err(|_| ApiError::bad("內容太長，無法做成 QR 碼"))?;
    let svg = code
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(320, 320)
        .dark_color(qrcode::render::svg::Color("#1f3b2d"))
        .light_color(qrcode::render::svg::Color("#ffffff"))
        .build();
    Ok(([(header::CONTENT_TYPE, "image/svg+xml"), (header::CACHE_CONTROL, "no-cache")], svg).into_response())
}

/// Keeps a page out of search engines: people get these addresses on site.
const UNLISTED: &str = "\n<meta name=\"robots\" content=\"noindex\">";

fn head(app: &App, title: &str, text: &str, path: &str, image: Option<String>) -> String {
    let e = web::escape;
    let url = app.public_url();
    let site = app.site().title;
    let full = if title == site { site.clone() } else { format!("{title}｜{site}") };
    let image = image.unwrap_or_else(|| "/share.jpg".into());
    format!(
        "<title>{}</title>\n<meta name=\"description\" content=\"{1}\">\n\
         <meta property=\"og:type\" content=\"website\">\n<meta property=\"og:site_name\" content=\"{2}\">\n\
         <meta property=\"og:title\" content=\"{3}\">\n<meta property=\"og:description\" content=\"{1}\">\n\
         <meta property=\"og:url\" content=\"{url}{4}\">\n<meta property=\"og:image\" content=\"{url}{5}\">\n\
         <meta name=\"twitter:card\" content=\"summary_large_image\">",
        e(&full),
        e(text),
        e(&site),
        e(title),
        e(path),
        e(&image)
    )
}

async fn home(State(app): State<Arc<App>>) -> Response {
    let s = app.site();
    web::scan_page(StatusCode::OK, &head(&app, &s.title, &s.tagline, "/", None))
}

#[derive(Deserialize)]
struct Preview {
    preview: Option<String>,
}

/// Shared by the scanner page `/w/…` and the picture page `/m/…`.
async fn work_page(
    State(app): State<Arc<App>>,
    Path(slug): Path<String>,
    Query(q): Query<Preview>,
    uri: axum::http::Uri,
) -> Response {
    let live = app.live();
    match live.work(&slug) {
        Some(w) => {
            let (m, site) = (&w.version.content.manifest, app.site());
            let tags = if is_open(&w.version) {
                head(&app, &m.title, &m.description, uri.path(), cover(&w.version))
            } else {
                head(&app, &site.title, &site.tagline, uri.path(), None)
            };
            web::scan_page(StatusCode::OK, &(tags + UNLISTED))
        }
        None if q.preview.is_some() => {
            let title = format!("<title>預覽｜{}</title>", web::escape(&app.site().title));
            web::scan_page(StatusCode::OK, &(title + UNLISTED))
        }
        None => web::scan_page(StatusCode::NOT_FOUND, "<title>找不到作品</title>"),
    }
}

async fn collection_page(State(app): State<Arc<App>>, Path(slug): Path<String>) -> Response {
    match app.live().collections.iter().find(|c| c.slug == slug) {
        Some(c) => {
            let path = format!("/b/{slug}");
            web::scan_page(StatusCode::OK, &(head(&app, &c.title, &c.description, &path, None) + UNLISTED))
        }
        None => web::scan_page(StatusCode::NOT_FOUND, "<title>找不到場域</title>"),
    }
}

async fn asset(uri: axum::http::Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    web::scan_file(path).unwrap_or_else(|| web::scan_page(StatusCode::NOT_FOUND, "<title>找不到頁面</title>"))
}

/// Lets the studio check from the browser that the public address works.
async fn health() -> Response {
    let open = [(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"), (header::CACHE_CONTROL, "no-store")];
    (open, Json(json!({"app": "popleaf", "version": crate::VERSION}))).into_response()
}

pub fn router(app: Arc<App>) -> Router {
    let studio = app.config.studio_port;
    let csp = HeaderValue::from_str(&format!(
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; \
         img-src 'self' blob: data:; media-src 'self' blob: data:; connect-src 'self' blob: data:; \
         font-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; \
         form-action 'none'; frame-ancestors 'self' http://127.0.0.1:{studio} http://localhost:{studio}"
    ))
    .expect("the policy is plain ASCII");
    Router::new()
        .route("/", get(home))
        .route("/w/{slug}", get(work_page))
        .route("/m/{slug}", get(work_page))
        .route("/b/{slug}", get(collection_page))
        .route("/f/{key}/{*path}", get(file))
        .route("/d/{name}", get(downloads::file))
        .route("/qr.svg", get(qr))
        .route("/healthz", get(health))
        .route("/api/scan", get(scan))
        .route("/api/found/{key}", get(found))
        .route("/api/event", post(event).layer(DefaultBodyLimit::max(1024)))
        .fallback(get(asset))
        .layer(middleware::from_fn(move |req: Request, next: Next| {
            let csp = csp.clone();
            async move { web::secure(next.run(req).await, &csp, true) }
        }))
        .with_state(app)
}
