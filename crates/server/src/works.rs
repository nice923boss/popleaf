//! Works and their versions: import, publish, roll back, trash.
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::Arc;

use axum::http::StatusCode;
use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use rusqlite::{Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::json;
use ts_rs::TS;

use crate::auth::{self, Actor};
use crate::db;
use crate::error::{ApiError, Result};
use crate::package::{self, Compiled, Manifest, Package, Report, MANIFEST};
use crate::serve::App;
use crate::store::{compressible, sha256};

const PREVIEW_HOURS: i64 = 24;

/// Everything a version consists of; files are references into the blob store.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Content {
    pub manifest: Manifest,
    pub report: Report,
    pub files: BTreeMap<String, FileRef>,
    pub targets: Vec<TargetData>,
    /// Blob of the gallery picture.
    pub cover: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FileRef {
    pub hash: String,
    pub size: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TargetData {
    pub id: String,
    pub plf: String,
    #[serde(default)]
    pub plf_size: u64,
    pub thumb: String,
    #[serde(default)]
    pub thumb_size: u64,
    pub aspect: f32,
}

#[derive(Clone, Debug)]
pub struct Version {
    pub id: i64,
    pub work_id: i64,
    pub number: u32,
    /// Unguessable name of the version in public file addresses.
    pub key: String,
    pub content: Arc<Content>,
    pub note: String,
    pub author: String,
    pub created_at: i64,
}

impl Version {
    /// Blob behind a public file path. `~/` holds generated files.
    pub fn blob(&self, path: &str) -> Option<&str> {
        let c = &self.content;
        if let Some(name) = path.strip_prefix("~/") {
            if name == "cover.jpg" {
                return c.cover.as_deref();
            }
            let (id, ext) = name.rsplit_once('.')?;
            let t = c.targets.iter().find(|t| t.id == id)?;
            return match ext {
                "plf" => Some(&t.plf),
                "jpg" if self.shows(id) => Some(&t.thumb),
                _ => None,
            };
        }
        // Pictures the owner has not cleared for the public stay private.
        let hidden = path == MANIFEST || c.manifest.targets.iter().any(|t| t.image == path && !t.public);
        if hidden {
            return None;
        }
        c.files.get(path).map(|f| f.hash.as_str())
    }

    pub fn shows(&self, target: &str) -> bool {
        self.content.manifest.targets.iter().any(|t| t.id == target && t.public)
    }
}

const VERSION_COLUMNS: &str = "v.id, v.work_id, v.number, v.key, v.data, v.note, v.author, v.created_at";

fn version_row(r: &Row) -> rusqlite::Result<Version> {
    let data: String = r.get(4)?;
    let content = serde_json::from_str(&data)
        .map_err(|e| rusqlite::Error::FromSqlConversionFailure(4, rusqlite::types::Type::Text, Box::new(e)))?;
    Ok(Version {
        id: r.get(0)?,
        work_id: r.get(1)?,
        number: r.get(2)?,
        key: r.get(3)?,
        content: Arc::new(content),
        note: r.get(5)?,
        author: r.get(6)?,
        created_at: r.get(7)?,
    })
}

struct WorkRow {
    id: i64,
    slug: String,
    live: Option<u32>,
    listed: bool,
    trashed: bool,
    updated_at: i64,
}

fn work_row(r: &Row) -> rusqlite::Result<WorkRow> {
    Ok(WorkRow {
        id: r.get("id")?,
        slug: r.get("slug")?,
        live: r.get("live")?,
        listed: r.get("listed")?,
        trashed: r.get::<_, Option<i64>>("trashed_at")?.is_some(),
        updated_at: r.get("updated_at")?,
    })
}

fn find_work(conn: &Connection, slug: &str) -> Result<WorkRow> {
    conn.query_row("SELECT * FROM works WHERE slug = ?1", [slug], work_row)
        .optional()?
        .ok_or_else(|| ApiError::missing("這個作品"))
}

/// Version `number` of a work, or its newest.
pub fn find_version(conn: &Connection, slug: &str, number: Option<u32>) -> Result<Version> {
    let sql = format!(
        "SELECT {VERSION_COLUMNS} FROM versions v JOIN works w ON w.id = v.work_id
         WHERE w.slug = ?1 AND (?2 IS NULL OR v.number = ?2) ORDER BY v.number DESC LIMIT 1"
    );
    conn.query_row(&sql, (slug, number), version_row).optional()?.ok_or_else(|| ApiError::missing("這個版本"))
}

// ---------------------------------------------------------------- live set

/// A published work as visitors see it.
pub struct LiveWork {
    pub slug: String,
    pub listed: bool,
    pub version: Version,
}

/// In-memory copy of what is public, rebuilt after every change, so visitors
/// never wait for the database.
#[derive(Default)]
pub struct Live {
    pub works: Vec<LiveWork>,
    pub collections: Vec<Collection>,
    by_slug: HashMap<String, usize>,
    by_key: HashMap<String, usize>,
    /// Blobs of files visitors may keep.
    offered: HashSet<String>,
}

impl Live {
    pub fn load(conn: &Connection) -> Result<Self> {
        let sql = format!(
            "SELECT {VERSION_COLUMNS}, w.slug, w.listed FROM works w
             JOIN versions v ON v.work_id = w.id AND v.number = w.live
             WHERE w.trashed_at IS NULL ORDER BY w.created_at DESC, w.id DESC"
        );
        let works = conn
            .prepare(&sql)?
            .query_map([], |r| Ok(LiveWork { version: version_row(r)?, slug: r.get(8)?, listed: r.get(9)? }))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(Self {
            by_slug: works.iter().enumerate().map(|(i, w)| (w.slug.clone(), i)).collect(),
            by_key: works.iter().enumerate().map(|(i, w)| (w.version.key.clone(), i)).collect(),
            offered: works.iter().flat_map(|w| crate::public::files(&w.version)).map(|f| f.hash).collect(),
            collections: collections(conn)?,
            works,
        })
    }

    pub fn work(&self, slug: &str) -> Option<&LiveWork> {
        self.by_slug.get(slug).map(|i| &self.works[*i])
    }

    pub fn offers(&self, hash: &str) -> bool {
        self.offered.contains(hash)
    }

    pub fn by_key(&self, key: &str) -> Option<&LiveWork> {
        self.by_key.get(key).map(|i| &self.works[*i])
    }
}

// ---------------------------------------------------------------- import

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct Imported {
    pub slug: String,
    pub version: u32,
    /// First version of a new work.
    pub created: bool,
    pub published: bool,
    /// Address visitors use once the work is published.
    pub url: String,
    pub report: Report,
}

fn invalid(report: Report) -> ApiError {
    let first = report.errors.first().map(|e| format!("{}：{}", e.at, e.message)).unwrap_or_default();
    let more = report.errors.len().saturating_sub(1);
    let tail = if more > 0 { format!("（另有 {more} 項）") } else { String::new() };
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "invalid_package", format!("套件沒有通過檢查：{first}{tail}"))
        .with(json!({ "report": report }))
}

pub fn invalid_issues(errors: Vec<package::Issue>) -> ApiError {
    invalid(Report { errors, ..Default::default() })
}

/// Adds warnings about pictures other published works already react to.
fn compare_with_live(app: &App, slug: &str, compiled: &[Compiled], report: &mut Report) -> Result<()> {
    let live = app.live();
    for c in compiled {
        for w in live.works.iter().filter(|w| w.slug != slug) {
            let near = |t: &&TargetData| (t.aspect / c.aspect - 1.0).abs() < 0.04;
            for t in w.version.content.targets.iter().filter(near) {
                if package::same_image(&app.store.read(&t.plf)?, &c.plf) {
                    let title = &w.version.content.manifest.title;
                    report.warnings.push(package::Issue {
                        at: format!("targets.{}", c.report.id),
                        message: format!("與已上架的「{title}」用了同一張辨識圖，首頁掃描時只會觸發其中一個"),
                    });
                }
            }
        }
    }
    Ok(())
}

/// Checks a package without storing anything.
pub fn check(app: &App, package: &Package) -> Result<Report> {
    let (mut report, compiled) = package.inspect();
    compare_with_live(app, &package.manifest.slug, &compiled, &mut report)?;
    Ok(report)
}

/// What a package holds and what importing it would do, for the owner to
/// decide on.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct Offer {
    pub manifest: package::Manifest,
    pub report: Report,
    /// Data URL of each readable target, by id.
    pub pictures: BTreeMap<String, String>,
    /// The work this would become a new version of.
    pub existing: Option<Existing>,
    /// Brings its own code, which runs on visitors' phones.
    pub has_code: bool,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct Existing {
    /// As the owner has set it up; an update should not undo that.
    pub manifest: package::Manifest,
    pub latest: u32,
    pub published: bool,
    pub trashed: bool,
}

pub fn offer(app: &App, package: Package) -> Result<Offer> {
    let (mut report, compiled) = package.inspect();
    compare_with_live(app, &package.manifest.slug, &compiled, &mut report)?;
    let picture = |c: &Compiled| format!("data:image/jpeg;base64,{}", STANDARD.encode(&c.thumb));
    Ok(Offer {
        pictures: compiled.iter().map(|c| (c.report.id.clone(), picture(c))).collect(),
        existing: existing(&app.db.lock(), &package.manifest.slug)?,
        has_code: package.manifest.scene.script.is_some(),
        manifest: package.manifest,
        report,
    })
}

fn existing(conn: &Connection, slug: &str) -> Result<Option<Existing>> {
    let Ok(work) = find_work(conn, slug) else { return Ok(None) };
    let v = find_version(conn, slug, None)?;
    Ok(Some(Existing {
        manifest: v.content.manifest.clone(),
        latest: v.number,
        published: work.live.is_some(),
        trashed: work.trashed,
    }))
}

/// Stores a package as the next version of its work. Slow: compiles targets.
pub fn import(app: &App, package: Package, actor: &Actor, note: &str, publish: bool) -> Result<Imported> {
    if publish {
        actor.may_publish()?;
    }
    let slug = package.manifest.slug.clone();
    if package::valid_slug(&slug) && find_work(&app.db.lock(), &slug).is_ok_and(|w| w.trashed) {
        let m = format!("「{slug}」在垃圾桶裡，請先還原或換一個 slug");
        return Err(ApiError::new(StatusCode::CONFLICT, "in_trash", m));
    }
    let (mut report, compiled) = package.inspect();
    if !report.errors.is_empty() {
        return Err(invalid(report));
    }
    compare_with_live(app, &slug, &compiled, &mut report)?;

    // Blobs are written before the row that claims them; keep the sweeper out.
    let _guard = app.blobs.lock();
    let mut files = BTreeMap::new();
    for (path, data) in &package.files {
        let hash = app.store.put(data, compressible(path))?;
        files.insert(path.clone(), FileRef { hash, size: data.len() as u64 });
    }
    let cover_source = package.manifest.cover.as_ref().and_then(|p| package.files.get(p));
    let cover = match cover_source {
        Some(d) => {
            let img = package::images::decode(d).map_err(|e| ApiError::bad(format!("cover：{e}")))?;
            Some(app.store.put(&package::images::thumbnail(&img), false)?)
        }
        None => {
            let open = package.manifest.targets.iter().position(|t| t.public);
            open.and_then(|i| compiled.get(i)).map(|c| app.store.put(&c.thumb, false)).transpose()?
        }
    };
    let mut targets = Vec::new();
    for c in &compiled {
        targets.push(TargetData {
            id: c.report.id.clone(),
            plf: app.store.put(&c.plf, true)?,
            plf_size: c.plf.len() as u64,
            thumb: app.store.put(&c.thumb, false)?,
            thumb_size: c.thumb.len() as u64,
            aspect: c.aspect,
        });
    }
    let content = Content { manifest: package.manifest, report: report.clone(), files, targets, cover };
    let (version, created) = {
        let mut conn = app.db.lock();
        let tx = conn.transaction()?;
        let result = add_version(&tx, &content, note, actor.name())?;
        if publish {
            set_live(&tx, &slug, Some(result.0), actor)?;
        }
        tx.commit()?;
        result
    };
    app.refresh()?;
    Ok(Imported { url: format!("{}/w/{slug}", app.public_url()), slug, version, created, published: publish, report })
}

// ---------------------------------------------------------------- samples

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub enum Place {
    /// Not among the owner's works yet.
    Missing,
    Added,
    Trashed,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct Sample {
    pub slug: String,
    pub title: String,
    pub place: Place,
}

/// The works `samples.json` names, as far as their folders are there.
pub fn samples(app: &App) -> Result<Vec<Sample>> {
    let dir = &app.config.samples;
    let Ok(names) = std::fs::read(dir.join("samples.json")) else { return Ok(Vec::new()) };
    let names: Vec<String> =
        serde_json::from_slice(&names).map_err(|e| ApiError::bad(format!("works/samples.json：{e}")))?;
    let conn = app.db.lock();
    let found = names.into_iter().filter(|n| package::valid_slug(n)).filter_map(|slug| {
        let text = std::fs::read(dir.join(&slug).join("popleaf.json")).ok()?;
        let manifest: package::Manifest = serde_json::from_slice(&text).ok()?;
        let place = match find_work(&conn, &slug) {
            Ok(w) if w.trashed => Place::Trashed,
            Ok(_) => Place::Added,
            Err(_) => Place::Missing,
        };
        (manifest.slug == slug).then_some(Sample { slug, title: manifest.title, place })
    });
    Ok(found.collect())
}

/// Publishes every sample the owner does not have. Leaves the others alone:
/// they may have been changed, or thrown away on purpose.
pub fn add_samples(app: &App, actor: &Actor) -> Result<Vec<Imported>> {
    actor.may_publish()?;
    let missing = samples(app)?.into_iter().filter(|s| s.place == Place::Missing);
    // The newest work is listed first, so the last to go in is the first sample.
    missing
        .rev()
        .map(|s| {
            let package = package::read_dir(&app.config.samples.join(&s.slug)).map_err(invalid_issues)?;
            import(app, package, actor, "示範作品", true)
        })
        .collect()
}

fn add_version(conn: &Connection, content: &Content, note: &str, author: &str) -> Result<(u32, bool)> {
    let now = db::now();
    let m = &content.manifest;
    if let Some(c) = &m.collection {
        conn.execute("INSERT OR IGNORE INTO collections (slug, title, created_at) VALUES (?1, ?1, ?2)", (c, now))?;
    }
    let created =
        conn.execute("INSERT OR IGNORE INTO works (slug, created_at, updated_at) VALUES (?1, ?2, ?2)", (&m.slug, now))? > 0;
    let work = find_work(conn, &m.slug)?;
    let number: u32 =
        conn.query_row("SELECT COALESCE(MAX(number), 0) + 1 FROM versions WHERE work_id = ?1", [work.id], |r| r.get(0))?;
    let key = &auth::random_token()[..20];
    conn.execute(
        "INSERT INTO versions (work_id, number, key, data, note, author, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        (work.id, number, key, serde_json::to_string(content)?, note.trim(), author, now),
    )?;
    conn.execute("UPDATE works SET updated_at = ?2 WHERE id = ?1", (work.id, now))?;
    db::audit(conn, author, if created { "建立作品" } else { "上傳新版本" }, &m.slug, &format!("v{number}"))?;
    Ok((number, created))
}

fn set_live(conn: &Connection, slug: &str, number: Option<u32>, actor: &Actor) -> Result<()> {
    let work = find_work(conn, slug)?;
    if work.trashed {
        return Err(ApiError::bad("作品在垃圾桶裡，請先還原"));
    }
    if number.is_some() {
        find_version(conn, slug, number)?;
    }
    conn.execute("UPDATE works SET live = ?2, updated_at = ?3 WHERE id = ?1", (work.id, number, db::now()))?;
    match number {
        Some(n) => db::audit(conn, actor.name(), "發布", slug, &format!("v{n}")),
        None => db::audit(conn, actor.name(), "下架", slug, ""),
    }
}

pub fn publish(app: &App, slug: &str, number: Option<u32>, actor: &Actor) -> Result<()> {
    actor.may_publish()?;
    {
        let conn = app.db.lock();
        let v = find_version(&conn, slug, number)?;
        set_live(&conn, slug, Some(v.number), actor)?;
    }
    app.refresh()
}

pub fn unpublish(app: &App, slug: &str, actor: &Actor) -> Result<()> {
    actor.may_publish()?;
    set_live(&app.db.lock(), slug, None, actor)?;
    app.refresh()
}

#[derive(Debug, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export, export_to = "api.ts", optional_fields)]
pub struct Edit {
    pub title: Option<String>,
    pub description: Option<String>,
    /// Empty string takes the work out of its collection.
    pub collection: Option<String>,
    /// Whether the gallery page lists the work.
    pub listed: Option<bool>,
}

/// Changes texts by adding a version, so the manifest stays the only source.
/// If the edited version was public, the new one takes its place.
pub fn edit(app: &App, slug: &str, e: Edit, actor: &Actor) -> Result<()> {
    {
        let mut conn = app.db.lock();
        let work = find_work(&conn, slug)?;
        let old = find_version(&conn, slug, None)?;
        let before = &old.content.manifest;
        let manifest = Manifest {
            title: e.title.map(|t| t.trim().to_string()).unwrap_or_else(|| before.title.clone()),
            description: e.description.unwrap_or_else(|| before.description.clone()),
            collection: match e.collection {
                Some(c) => Some(c).filter(|c| !c.is_empty()),
                None => before.collection.clone(),
            },
            ..before.clone()
        };
        let changed = serde_json::to_value(&manifest)? != serde_json::to_value(before)?;
        if changed || e.listed.is_some() {
            actor.may_publish()?;
        }
        let problems = package::check_texts(&manifest);
        if !problems.is_empty() {
            return Err(invalid_issues(problems));
        }
        let tx = conn.transaction()?;
        if let Some(l) = e.listed {
            tx.execute("UPDATE works SET listed = ?2 WHERE id = ?1", (work.id, l))?;
        }
        if changed {
            let text = serde_json::to_vec_pretty(&manifest)?;
            let hash = app.store.put(&text, true)?;
            let mut files = old.content.files.clone();
            files.insert(MANIFEST.into(), FileRef { hash, size: text.len() as u64 });
            let content = Content { manifest, files, ..(*old.content).clone() };
            let (n, _) = add_version(&tx, &content, "修改文字", actor.name())?;
            if work.live == Some(old.number) {
                set_live(&tx, slug, Some(n), actor)?;
            }
        }
        tx.commit()?;
    }
    app.refresh()
}

// ---------------------------------------------------------------- trash

pub fn trash(app: &App, slug: &str) -> Result<()> {
    {
        let conn = app.db.lock();
        let w = find_work(&conn, slug)?;
        conn.execute("UPDATE works SET trashed_at = ?2, live = NULL WHERE id = ?1", (w.id, db::now()))?;
        db::audit(&conn, "管理者", "移到垃圾桶", slug, "")?;
    }
    app.refresh()
}

pub fn restore(app: &App, slug: &str) -> Result<()> {
    let conn = app.db.lock();
    let w = find_work(&conn, slug)?;
    conn.execute("UPDATE works SET trashed_at = NULL WHERE id = ?1", [w.id])?;
    db::audit(&conn, "管理者", "從垃圾桶還原", slug, "")
}

pub fn delete_forever(app: &App, slug: &str) -> Result<()> {
    {
        let conn = app.db.lock();
        let w = find_work(&conn, slug)?;
        if !w.trashed {
            return Err(ApiError::bad("請先移到垃圾桶"));
        }
        conn.execute("DELETE FROM works WHERE id = ?1", [w.id])?;
        db::audit(&conn, "管理者", "永久刪除", slug, "")?;
    }
    sweep(app)
}

pub fn delete_version(app: &App, slug: &str, number: u32) -> Result<()> {
    {
        let conn = app.db.lock();
        let w = find_work(&conn, slug)?;
        let v = find_version(&conn, slug, Some(number))?;
        if w.live == Some(number) {
            return Err(ApiError::bad("這個版本正在公開，請先發布其他版本或下架"));
        }
        let left: i64 = conn.query_row("SELECT COUNT(*) FROM versions WHERE work_id = ?1", [w.id], |r| r.get(0))?;
        if left == 1 {
            return Err(ApiError::bad("這是唯一的版本，請改為刪除整個作品"));
        }
        conn.execute("DELETE FROM versions WHERE id = ?1", [v.id])?;
        db::audit(&conn, "管理者", "刪除版本", slug, &format!("v{number}"))?;
    }
    sweep(app)
}

/// Removes files no version uses any more.
fn sweep(app: &App) -> Result<()> {
    let _guard = app.blobs.lock();
    let mut used = BTreeSet::new();
    {
        let conn = app.db.lock();
        let mut stmt = conn.prepare(&format!("SELECT {VERSION_COLUMNS} FROM versions v"))?;
        for v in stmt.query_map([], version_row)? {
            let c = v?.content;
            used.extend(c.files.values().map(|f| f.hash.clone()));
            used.extend(c.targets.iter().flat_map(|t| [t.plf.clone(), t.thumb.clone()]));
            used.extend(c.cover.clone());
        }
    }
    let (n, bytes) = app.store.sweep(|h| used.contains(h))?;
    log::info!("removed {n} unused files, {bytes} bytes");
    Ok(())
}

// ---------------------------------------------------------------- views

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct WorkCard {
    pub slug: String,
    pub title: String,
    pub description: String,
    pub collection: Option<String>,
    /// Public version, if any.
    pub live: Option<u32>,
    pub latest: u32,
    pub listed: bool,
    pub trashed: bool,
    /// Lowest rating among the targets.
    pub stars: f32,
    pub targets: usize,
    /// Address of a picture, relative to the studio.
    pub picture: String,
    #[ts(type = "number")]
    pub bytes: u64,
    #[ts(type = "number")]
    pub updated_at: i64,
    /// Totals of the last 30 days.
    pub opens: u32,
    pub finds: u32,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct VersionInfo {
    pub number: u32,
    pub note: String,
    pub author: String,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub bytes: u64,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct DayCount {
    pub day: String,
    pub event: String,
    pub count: u32,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct WorkDetail {
    pub card: WorkCard,
    /// Manifest and report of the newest version.
    pub manifest: Manifest,
    pub report: Report,
    pub versions: Vec<VersionInfo>,
    pub stats: Vec<DayCount>,
    pub url: String,
    pub files: Vec<FileInfo>,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct FileInfo {
    pub path: String,
    #[ts(type = "number")]
    pub size: u64,
}

fn since(days: i64) -> String {
    (chrono::Local::now() - chrono::Duration::days(days)).format("%Y-%m-%d").to_string()
}

fn card(conn: &Connection, w: &WorkRow, v: &Version) -> Result<WorkCard> {
    let total = |event: &str| -> Result<u32> {
        let sql = "SELECT COALESCE(SUM(count), 0) FROM stats WHERE work_id = ?1 AND event = ?2 AND day > ?3";
        Ok(conn.query_row(sql, (w.id, event, since(30)), |r| r.get(0))?)
    };
    let m = &v.content.manifest;
    let first = m.targets.first().map(|t| t.id.as_str()).unwrap_or("");
    Ok(WorkCard {
        slug: w.slug.clone(),
        title: m.title.clone(),
        description: m.description.clone(),
        collection: m.collection.clone(),
        live: w.live,
        latest: v.number,
        listed: w.listed,
        trashed: w.trashed,
        stars: v.content.report.targets.iter().map(|t| t.stars).fold(5.0, f32::min),
        targets: m.targets.len(),
        picture: format!("/api/works/{}/versions/{}/targets/{first}.jpg", w.slug, v.number),
        bytes: v.content.report.bytes,
        updated_at: w.updated_at,
        opens: total("open")?,
        finds: total("found")?,
    })
}

pub fn list(conn: &Connection) -> Result<Vec<WorkCard>> {
    let rows = conn
        .prepare("SELECT * FROM works ORDER BY updated_at DESC, id DESC")?
        .query_map([], work_row)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    rows.iter().map(|w| card(conn, w, &find_version(conn, &w.slug, None)?)).collect()
}

pub fn detail(app: &App, slug: &str) -> Result<WorkDetail> {
    let conn = app.db.lock();
    let w = find_work(&conn, slug)?;
    let v = find_version(&conn, slug, None)?;
    let versions = conn
        .prepare(&format!("SELECT {VERSION_COLUMNS} FROM versions v WHERE v.work_id = ?1 ORDER BY v.number DESC"))?
        .query_map([w.id], version_row)?
        .map(|v| {
            v.map(|v| VersionInfo {
                number: v.number,
                bytes: v.content.report.bytes,
                note: v.note,
                author: v.author,
                created_at: v.created_at,
            })
        })
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let stats = conn
        .prepare("SELECT day, event, count FROM stats WHERE work_id = ?1 AND day > ?2 ORDER BY day")?
        .query_map((w.id, since(30)), |r| Ok(DayCount { day: r.get(0)?, event: r.get(1)?, count: r.get(2)? }))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(WorkDetail {
        card: card(&conn, &w, &v)?,
        manifest: v.content.manifest.clone(),
        report: v.content.report.clone(),
        versions,
        stats,
        url: format!("{}/w/{slug}", app.public_url()),
        files: v.content.files.iter().map(|(p, f)| FileInfo { path: p.clone(), size: f.size }).collect(),
    })
}

/// The files of a version, for downloading or as a starting point for edits.
pub fn export(app: &App, slug: &str, number: Option<u32>) -> Result<(u32, Vec<u8>)> {
    let v = find_version(&app.db.lock(), slug, number)?;
    let mut files = BTreeMap::new();
    for (path, f) in &v.content.files {
        files.insert(path.clone(), app.store.read(&f.hash)?);
    }
    Ok((v.number, package::write_zip(&files)))
}

// ---------------------------------------------------------------- previews

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct PreviewLink {
    /// For a phone, through the public address.
    pub url: String,
    /// For the studio on this computer.
    pub local_url: String,
    pub version: u32,
    #[ts(type = "number")]
    pub expires_at: i64,
}

pub fn preview(app: &App, slug: &str, number: Option<u32>) -> Result<PreviewLink> {
    let conn = app.db.lock();
    let v = find_version(&conn, slug, number)?;
    let token = &auth::random_token()[..24];
    let now = db::now();
    let expires_at = now + PREVIEW_HOURS * 3600;
    conn.execute("DELETE FROM previews WHERE expires_at < ?1", [now])?;
    conn.execute("INSERT INTO previews VALUES (?1, ?2, ?3)", (sha256(token.as_bytes()), v.id, expires_at))?;
    let path = format!("/w/{slug}?preview={token}");
    Ok(PreviewLink {
        url: format!("{}{path}", app.public_url()),
        local_url: format!("{}{path}", app.config.local_public_url()),
        version: v.number,
        expires_at,
    })
}

pub fn preview_version(conn: &Connection, slug: &str, token: &str) -> Result<Option<Version>> {
    let sql = format!(
        "SELECT {VERSION_COLUMNS} FROM previews p JOIN versions v ON v.id = p.version_id
         JOIN works w ON w.id = v.work_id WHERE p.hash = ?1 AND p.expires_at > ?2 AND w.slug = ?3"
    );
    Ok(conn.query_row(&sql, (sha256(token.as_bytes()), db::now(), slug), version_row).optional()?)
}

/// A version whose files a preview link currently opens up.
pub fn previewed_by_key(conn: &Connection, key: &str) -> Result<Option<Version>> {
    let sql = format!(
        "SELECT {VERSION_COLUMNS} FROM versions v WHERE v.key = ?1
         AND EXISTS (SELECT 1 FROM previews p WHERE p.version_id = v.id AND p.expires_at > ?2)"
    );
    Ok(conn.query_row(&sql, (key, db::now()), version_row).optional()?)
}

// ---------------------------------------------------------------- collections and counts

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct Collection {
    pub slug: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
}

pub fn collections(conn: &Connection) -> Result<Vec<Collection>> {
    let list = conn
        .prepare("SELECT slug, title, description FROM collections ORDER BY created_at, slug")?
        .query_map([], |r| Ok(Collection { slug: r.get(0)?, title: r.get(1)?, description: r.get(2)? }))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(list)
}

pub fn save_collection(app: &App, c: &Collection, actor: &Actor) -> Result<()> {
    if !package::valid_slug(&c.slug) {
        return Err(ApiError::bad("代稱只能用小寫英文、數字與連字號，2 到 48 個字"));
    }
    if !(1..=60).contains(&c.title.trim().chars().count()) || c.description.chars().count() > 600 {
        return Err(ApiError::bad("名稱 1 到 60 個字，說明最多 600 個字"));
    }
    {
        let conn = app.db.lock();
        conn.execute(
            "INSERT INTO collections VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (slug) DO UPDATE SET title = excluded.title, description = excluded.description",
            (&c.slug, c.title.trim(), &c.description, db::now()),
        )?;
        db::audit(&conn, actor.name(), "儲存場域", &c.slug, &c.title)?;
    }
    app.refresh()
}

pub fn delete_collection(app: &App, slug: &str) -> Result<()> {
    {
        let conn = app.db.lock();
        let used = list(&conn)?.iter().any(|w| w.collection.as_deref() == Some(slug));
        if used {
            return Err(ApiError::bad("還有作品在這個場域裡，請先移出"));
        }
        conn.execute("DELETE FROM collections WHERE slug = ?1", [slug])?;
        db::audit(&conn, "管理者", "刪除場域", slug, "")?;
    }
    app.refresh()
}

/// Adds one to a daily counter. No visitor data is stored.
pub fn count(conn: &Connection, work_id: i64, event: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO stats VALUES (?1, ?2, ?3, 1) ON CONFLICT DO UPDATE SET count = count + 1",
        (work_id, chrono::Local::now().format("%Y-%m-%d").to_string(), event),
    )?;
    Ok(())
}
