//! The studio API: everything that changes something. Loopback only.
use std::collections::BTreeMap;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, FromRequest, Multipart, Path, Query, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::auth::{self, Actor, Owner};
use crate::db;
use crate::error::{ApiError, Result};
use crate::explorer;
use crate::package::{self, Changes, Package, Report, TargetReport, MAX_BYTES};
use crate::public::qr_svg;
use crate::serve::{App, Site};
use crate::store::write_atomic;
use crate::tunnel::TunnelStatus;
use crate::web;
use crate::works::{self, Collection, Edit, Imported, Offer, PreviewLink, WorkCard, WorkDetail};

type Shared = State<Arc<App>>;

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct StudioState {
    pub version: String,
    /// False until the owner has chosen a password.
    pub has_owner: bool,
    pub signed_in: bool,
    pub site: Site,
    pub public_url: String,
    pub local_public_url: String,
}

/// Runs slow work off the async threads.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tokio::task::spawn_blocking(f).await?
}

async fn state(State(app): Shared, actor: Result<Actor>) -> Result<Json<StudioState>> {
    let has_owner = auth::has_owner(&app.db.lock())?;
    Ok(Json(StudioState {
        version: crate::VERSION.into(),
        has_owner,
        signed_in: actor.is_ok(),
        site: app.site(),
        public_url: app.public_url(),
        local_public_url: app.config.local_public_url(),
    }))
}

#[derive(Deserialize)]
struct Password {
    password: String,
}

fn with_cookie(cookie: String) -> Response {
    ([(header::SET_COOKIE, cookie)], StatusCode::NO_CONTENT).into_response()
}

async fn setup(State(app): Shared, Json(b): Json<Password>) -> Result<Response> {
    blocking(move || {
        let conn = app.db.lock();
        auth::set_first_password(&conn, &b.password)?;
        Ok(with_cookie(auth::open_session(&conn)?))
    })
    .await
}

async fn login(State(app): Shared, Json(b): Json<Password>) -> Result<Response> {
    blocking(move || {
        auth::check_password(&app, &b.password)?;
        let conn = app.db.lock();
        Ok(with_cookie(auth::open_session(&conn)?))
    })
    .await
}

async fn logout(State(app): Shared, headers: HeaderMap) -> Result<Response> {
    Ok(with_cookie(auth::close_session(&app.db.lock(), &headers)?))
}

#[derive(Deserialize)]
struct NewPassword {
    old: String,
    new: String,
}

async fn password(_: Owner, State(app): Shared, Json(b): Json<NewPassword>) -> Result<Response> {
    blocking(move || {
        auth::change_password(&app, &b.old, &b.new)?;
        let conn = app.db.lock();
        Ok(with_cookie(auth::open_session(&conn)?))
    })
    .await
}

// ---------------------------------------------------------------- works

async fn list(_: Actor, State(app): Shared) -> Result<Json<Vec<WorkCard>>> {
    Ok(Json(works::list(&app.db.lock())?))
}

async fn detail(_: Actor, State(app): Shared, Path(slug): Path<String>) -> Result<Json<WorkDetail>> {
    Ok(Json(works::detail(&app, &slug)?))
}

/// A package from the request: a zip as the body, or a form with one part per
/// file, named by its path. In a form, `:package` holds a zip instead,
/// `:changes` the owner's decisions and `:picture/<id>` a new target picture.
async fn read_package(app: &Arc<App>, req: Request) -> Result<Package> {
    let form = req
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.starts_with("multipart/form-data"));
    if !form {
        let body = Bytes::from_request(req, app).await.map_err(too_big)?;
        return blocking(move || package::read_zip(&body).map_err(works::invalid_issues)).await;
    }
    let bad = |e: &dyn std::fmt::Display| ApiError::bad(e.to_string());
    let mut parts = Multipart::from_request(req, app).await.map_err(|e| bad(&e))?;
    let (mut files, mut pictures) = (BTreeMap::new(), BTreeMap::new());
    let (mut zip, mut changes) = (None, Changes::default());
    while let Some(f) = parts.next_field().await.map_err(|e| bad(&e))? {
        let name = f.name().unwrap_or("").to_string();
        let data = f.bytes().await.map_err(|e| bad(&e))?;
        if name == ":package" {
            zip = Some(data);
        } else if name == ":changes" {
            changes = serde_json::from_slice(&data).map_err(|e| bad(&e))?;
        } else if let Some(id) = name.strip_prefix(":picture/") {
            pictures.insert(id.to_string(), data.to_vec());
        } else {
            let path =
                package::clean_path(&name).ok_or_else(|| ApiError::bad(format!("不允許的檔案路徑：{name}")))?;
            files.insert(path, data.to_vec());
        }
    }
    blocking(move || {
        let read = zip.map_or_else(|| package::from_files(files), |z| package::read_zip(&z));
        read.and_then(|p| p.with(changes, pictures)).map_err(works::invalid_issues)
    })
    .await
}

fn too_big(e: impl std::fmt::Display) -> ApiError {
    log::warn!("upload refused: {e}");
    ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "too_large", format!("上傳上限是 {} MB", MAX_BYTES >> 20))
}

#[derive(Deserialize)]
struct ImportQuery {
    #[serde(default)]
    publish: u8,
    #[serde(default)]
    note: String,
}

async fn import(actor: Actor, State(app): Shared, Query(q): Query<ImportQuery>, req: Request) -> Result<Json<Imported>> {
    let package = read_package(&app, req).await?;
    let done = blocking(move || works::import(&app, package, &actor, &q.note, q.publish == 1)).await?;
    Ok(Json(done))
}

#[derive(Serialize)]
struct Example {
    title: Option<String>,
}

/// The work that came with the app, while its folder is there.
async fn example(_: Owner, State(app): Shared) -> Result<Json<Example>> {
    let title = blocking(move || Ok(package::read_dir(&app.config.example).ok().map(|p| p.manifest.title))).await?;
    Ok(Json(Example { title }))
}

async fn add_example(_: Owner, actor: Actor, State(app): Shared) -> Result<Json<Imported>> {
    let done = blocking(move || {
        let package = package::read_dir(&app.config.example).map_err(works::invalid_issues)?;
        works::import(&app, package, &actor, "示範作品", true)
    })
    .await?;
    Ok(Json(done))
}

async fn check(_: Actor, State(app): Shared, req: Request) -> Result<Json<Report>> {
    let package = read_package(&app, req).await?;
    Ok(Json(blocking(move || works::check(&app, &package)).await?))
}

/// Everything the owner should see before importing somebody else's package.
async fn inspect(_: Actor, State(app): Shared, req: Request) -> Result<Json<Offer>> {
    let package = read_package(&app, req).await?;
    Ok(Json(blocking(move || works::offer(&app, package)).await?))
}

async fn check_image(_: Actor, body: Bytes) -> Result<Json<TargetReport>> {
    let done = blocking(move || package::compile("image", &body).map_err(ApiError::bad)).await?;
    Ok(Json(done.report))
}

async fn edit(actor: Actor, State(app): Shared, Path(slug): Path<String>, Json(e): Json<Edit>) -> Result<Json<WorkDetail>> {
    works::edit(&app, &slug, e, &actor)?;
    Ok(Json(works::detail(&app, &slug)?))
}

#[derive(Deserialize, Default)]
struct Which {
    version: Option<u32>,
}

async fn publish(
    actor: Actor,
    State(app): Shared,
    Path(slug): Path<String>,
    Query(q): Query<Which>,
) -> Result<Json<WorkDetail>> {
    works::publish(&app, &slug, q.version, &actor)?;
    Ok(Json(works::detail(&app, &slug)?))
}

async fn unpublish(actor: Actor, State(app): Shared, Path(slug): Path<String>) -> Result<Json<WorkDetail>> {
    works::unpublish(&app, &slug, &actor)?;
    Ok(Json(works::detail(&app, &slug)?))
}

async fn preview(_: Actor, State(app): Shared, Path(slug): Path<String>, Query(q): Query<Which>) -> Result<Json<PreviewLink>> {
    Ok(Json(works::preview(&app, &slug, q.version)?))
}

async fn export(_: Actor, State(app): Shared, Path(slug): Path<String>, Query(q): Query<Which>) -> Result<Response> {
    let name = slug.clone();
    let (n, zip) = blocking(move || works::export(&app, &slug, q.version)).await?;
    let head = [
        (header::CONTENT_TYPE, "application/zip".to_string()),
        (header::CONTENT_DISPOSITION, format!("attachment; filename=\"{name}-v{n}.popleaf\"")),
    ];
    Ok((head, zip).into_response())
}

async fn kit(_: Actor, Path(which): Path<String>) -> Result<Response> {
    let name = match which.as_str() {
        "prompt" => "popleaf-prompt.txt",
        "skill" => "popleaf-skill.zip",
        "workbench" => "popleaf-workbench.html",
        _ => return Err(ApiError::missing("這個下載項目")),
    };
    Ok(web::kit(name))
}

async fn trash(_: Owner, State(app): Shared, Path(slug): Path<String>) -> Result<StatusCode> {
    works::trash(&app, &slug)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn restore(_: Owner, State(app): Shared, Path(slug): Path<String>) -> Result<StatusCode> {
    works::restore(&app, &slug)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn delete_forever(_: Owner, State(app): Shared, Path(slug): Path<String>) -> Result<StatusCode> {
    blocking(move || works::delete_forever(&app, &slug)).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn delete_version(_: Owner, State(app): Shared, Path((slug, n)): Path<(String, u32)>) -> Result<StatusCode> {
    blocking(move || works::delete_version(&app, &slug, n)).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The reference picture of a target, including ones hidden from visitors.
async fn target_image(_: Actor, State(app): Shared, Path((slug, n, file)): Path<(String, u32, String)>) -> Result<Response> {
    let v = works::find_version(&app.db.lock(), &slug, Some(n))?;
    let id = file.strip_suffix(".jpg").unwrap_or(&file);
    let t = v.content.targets.iter().find(|t| t.id == id).ok_or_else(|| ApiError::missing("這張圖"))?;
    let head = [(header::CONTENT_TYPE, "image/jpeg"), (header::CACHE_CONTROL, "private, max-age=86400")];
    Ok((head, app.store.read(&t.thumb)?).into_response())
}

// ---------------------------------------------------------------- collections

async fn collections(_: Actor, State(app): Shared) -> Result<Json<Vec<Collection>>> {
    Ok(Json(works::collections(&app.db.lock())?))
}

async fn save_collection(actor: Actor, State(app): Shared, Json(c): Json<Collection>) -> Result<StatusCode> {
    actor.may_publish()?;
    works::save_collection(&app, &c, &actor)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn delete_collection(_: Owner, State(app): Shared, Path(slug): Path<String>) -> Result<StatusCode> {
    works::delete_collection(&app, &slug)?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------- tokens

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct TokenInfo {
    #[ts(type = "number")]
    pub id: i64,
    pub name: String,
    pub hint: String,
    pub can_publish: bool,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number | null")]
    pub used_at: Option<i64>,
}

/// Name of the token that lives in the key file for Claude Code.
const LOCAL_TOOL: &str = "Claude Code";

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct TokenList {
    pub tokens: Vec<TokenInfo>,
    /// Whether Claude Code on this computer has a working key.
    pub connected: bool,
    pub key_file: String,
    /// Folder of the project, where Claude Code should be opened.
    pub home: String,
}

async fn tokens(_: Owner, State(app): Shared) -> Result<Json<TokenList>> {
    let tokens = app
        .db
        .lock()
        .prepare("SELECT id, name, hint, can_publish, created_at, used_at FROM tokens ORDER BY id DESC")?
        .query_map([], |r| {
            Ok(TokenInfo {
                id: r.get(0)?,
                name: r.get(1)?,
                hint: r.get(2)?,
                can_publish: r.get(3)?,
                created_at: r.get(4)?,
                used_at: r.get(5)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let key = app.config.key_file();
    let connected = key.is_file() && tokens.iter().any(|t| t.name == LOCAL_TOOL);
    let home = app.config.data.parent().unwrap_or(&app.config.data).display().to_string();
    Ok(Json(TokenList { tokens, connected, key_file: key.display().to_string(), home }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewToken {
    name: String,
    can_publish: bool,
}

#[derive(Serialize, TS)]
#[ts(export, export_to = "api.ts")]
pub struct IssuedToken {
    /// Shown once; only its hash is stored.
    pub token: String,
}

async fn new_token(_: Owner, State(app): Shared, Json(b): Json<NewToken>) -> Result<Json<IssuedToken>> {
    let name = b.name.trim();
    if !(1..=40).contains(&name.chars().count()) || name == LOCAL_TOOL {
        return Err(ApiError::bad("名稱要 1 到 40 個字，且不能是「Claude Code」"));
    }
    let conn = app.db.lock();
    let token = auth::issue_token(&conn, name, b.can_publish)?;
    db::audit(&conn, "管理者", "建立金鑰", name, if b.can_publish { "可發布" } else { "只能上傳草稿" })?;
    Ok(Json(IssuedToken { token }))
}

async fn revoke_token(_: Owner, State(app): Shared, Path(id): Path<i64>) -> Result<StatusCode> {
    let conn = app.db.lock();
    let name: String = conn.query_row("SELECT name FROM tokens WHERE id = ?1", [id], |r| r.get(0))
        .map_err(|_| ApiError::missing("這把金鑰"))?;
    conn.execute("DELETE FROM tokens WHERE id = ?1", [id])?;
    if name == LOCAL_TOOL {
        let _ = std::fs::remove_file(app.config.key_file());
    }
    db::audit(&conn, "管理者", "撤銷金鑰", &name, "")?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Connect {
    can_publish: bool,
}

/// Gives Claude Code on this computer a key without the key passing through a
/// chat: it goes straight into a file the `popleaf` command reads.
async fn connect(_: Owner, State(app): Shared, Json(b): Json<Connect>) -> Result<StatusCode> {
    let conn = app.db.lock();
    conn.execute("DELETE FROM tokens WHERE name = ?1", [LOCAL_TOOL])?;
    let token = auth::issue_token(&conn, LOCAL_TOOL, b.can_publish)?;
    write_atomic(&app.config.key_file(), token.as_bytes())?;
    db::audit(&conn, "管理者", "授權 Claude Code", "", if b.can_publish { "可發布" } else { "只能上傳草稿" })?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------- tunnel, settings, audit

async fn tunnel(_: Actor, State(app): Shared) -> Json<TunnelStatus> {
    Json(app.tunnel.status().await)
}

#[derive(Deserialize)]
struct Switch {
    on: bool,
}

async fn switch_tunnel(_: Owner, State(app): Shared, Json(b): Json<Switch>) -> Result<Json<TunnelStatus>> {
    if b.on {
        app.tunnel.start().map_err(ApiError::bad)?;
    } else {
        app.tunnel.stop();
    }
    {
        let conn = app.db.lock();
        db::save_setting(&conn, "tunnel", &b.on)?;
        db::audit(&conn, "管理者", if b.on { "開啟對外連線" } else { "關閉對外連線" }, "", "")?;
    }
    Ok(Json(app.tunnel.status().await))
}

async fn save_site(_: Owner, State(app): Shared, Json(s): Json<Site>) -> Result<StatusCode> {
    if !(1..=40).contains(&s.title.trim().chars().count()) || s.tagline.chars().count() > 120 {
        return Err(ApiError::bad("站名 1 到 40 個字，標語最多 120 個字"));
    }
    {
        let conn = app.db.lock();
        db::save_setting(&conn, "site", &s)?;
        db::audit(&conn, "管理者", "修改網站設定", "", &s.title)?;
    }
    app.refresh()?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize, TS)]
#[ts(export, export_to = "api.ts")]
pub struct AuditEntry {
    #[ts(type = "number")]
    pub at: i64,
    pub actor: String,
    pub action: String,
    pub subject: String,
    pub detail: String,
}

async fn audit(_: Owner, State(app): Shared) -> Result<Json<Vec<AuditEntry>>> {
    let list = app
        .db
        .lock()
        .prepare("SELECT at, actor, action, subject, detail FROM audit ORDER BY id DESC LIMIT 200")?
        .query_map([], |r| {
            Ok(AuditEntry { at: r.get(0)?, actor: r.get(1)?, action: r.get(2)?, subject: r.get(3)?, detail: r.get(4)? })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(Json(list))
}

/// Opens the project folder in Explorer, on top of the browser.
async fn reveal(_: Owner, State(app): Shared) -> StatusCode {
    let home = app.config.data.parent().unwrap_or(&app.config.data).to_path_buf();
    tokio::task::spawn_blocking(move || explorer::show(&home, false));
    StatusCode::NO_CONTENT
}

#[derive(Deserialize)]
struct Text {
    text: String,
}

async fn qr(_: Actor, Query(q): Query<Text>) -> Result<Response> {
    qr_svg(&q.text)
}

async fn unknown() -> ApiError {
    ApiError::missing("這個 API")
}

async fn page(uri: axum::http::Uri) -> Response {
    web::studio(uri.path().trim_start_matches('/'))
}

pub fn router(app: Arc<App>) -> Router {
    let public = app.config.local_public_url();
    let remote = app.tunnel.url().unwrap_or_default();
    let csp = HeaderValue::from_str(&format!(
        "default-src 'self'; script-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; \
         font-src 'self' data:; connect-src 'self' {public} {remote}; frame-src {public}; object-src 'none'; \
         base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    ))
    .expect("addresses are plain ASCII");
    let upload = DefaultBodyLimit::max(MAX_BYTES as usize + 1024 * 1024);
    let api = Router::new()
        .route("/state", get(state))
        .route("/setup", post(setup))
        .route("/login", post(login))
        .route("/logout", post(logout))
        .route("/password", post(password))
        .route("/works", get(list))
        .route("/works/import", post(import).layer(upload.clone()))
        .route("/example", get(example).post(add_example))
        .route("/check", post(check).layer(upload.clone()))
        .route("/inspect", post(inspect).layer(upload))
        .route("/check-image", post(check_image).layer(DefaultBodyLimit::max(64 * 1024 * 1024)))
        .route("/works/{slug}", get(detail).patch(edit).delete(trash))
        .route("/works/{slug}/publish", post(publish))
        .route("/works/{slug}/unpublish", post(unpublish))
        .route("/works/{slug}/preview", post(preview))
        .route("/works/{slug}/export", get(export))
        .route("/works/{slug}/restore", post(restore))
        .route("/works/{slug}/forever", delete(delete_forever))
        .route("/works/{slug}/versions/{n}", delete(delete_version))
        .route("/works/{slug}/versions/{n}/targets/{file}", get(target_image))
        .route("/kit/{which}", get(kit))
        .route("/collections", get(collections).put(save_collection))
        .route("/collections/{slug}", delete(delete_collection))
        .route("/tokens", get(tokens).post(new_token))
        .route("/tokens/{id}", delete(revoke_token))
        .route("/connect", post(connect))
        .route("/tunnel", get(tunnel).put(switch_tunnel))
        .route("/site", put(save_site))
        .route("/audit", get(audit))
        .route("/reveal", post(reveal))
        .route("/qr", get(qr))
        .fallback(unknown);
    Router::new()
        .nest("/api", api)
        .fallback(get(page))
        .layer(middleware::from_fn_with_state(app.clone(), auth::local_only))
        .layer(middleware::from_fn(move |req: Request, next: Next| {
            let csp = csp.clone();
            async move { web::secure(next.run(req).await, &csp, false) }
        }))
        .with_state(app)
}
