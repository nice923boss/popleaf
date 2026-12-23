//! The `popleaf.json` package: what a work consists of, and every check it has
//! to pass before it can be published. The CLI runs the same checks offline.
use std::collections::{BTreeMap, BTreeSet};
use std::io::{Cursor, Read, Write};
use std::path::Path;

use base64::Engine as _;
use popleaf_tracker::{rating, Target};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

pub mod images;

pub const SCHEMA: u32 = 1;
pub const MANIFEST: &str = "popleaf.json";
pub const MAX_BYTES: u64 = 200 * 1024 * 1024;
const MAX_FILES: usize = 1500;
const HEAVY_BYTES: u64 = 25 * 1024 * 1024;
const HEAVY_TRIANGLES: u64 = 250_000;
const HEAVY_TEXTURE: u64 = 4 * 1024 * 1024;
/// Below this an image is refused; phones would hardly ever lock on.
pub const MIN_STARS: f32 = 2.0;
const GOOD_STARS: f32 = 3.5;

const ALLOWED: &[&str] = &[
    "json", "js", "mjs", "glb", "gltf", "bin", "png", "jpg", "jpeg", "webp", "svg", "hdr", "mp4", "webm",
    "mp3", "m4a", "ogg", "wav", "woff2", "ttf", "txt", "vtt",
];

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "manifest.ts", optional_fields)]
pub struct Manifest {
    pub schema: u32,
    /// Part of the public address: lowercase letters, digits and hyphens.
    pub slug: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    /// Slug of the collection (for example a picture book) this belongs to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub collection: Option<String>,
    /// Shown on the work's page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub credit: Option<String>,
    /// Picture for the gallery. Falls back to the first public target.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover: Option<String>,
    pub targets: Vec<TargetSpec>,
    pub scene: Scene,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "manifest.ts", optional_fields)]
pub struct TargetSpec {
    pub id: String,
    pub image: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    /// Printed width. Only used for hints such as "hold the phone closer".
    #[serde(default = "default_width")]
    pub width_mm: f32,
    /// Whether visitors may see and download the picture itself.
    #[serde(default)]
    pub public: bool,
}

fn default_width() -> f32 {
    150.0
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "manifest.ts")]
pub enum Posture {
    /// Lies on a table, content stands on it.
    #[default]
    Table,
    /// Hangs on a wall, content comes towards the viewer.
    Wall,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "manifest.ts", optional_fields)]
pub struct Scene {
    #[serde(default)]
    pub posture: Posture,
    /// ES module with a default-exported scene function.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub script: Option<String>,
    /// Ready-made building blocks for works without a script.
    #[serde(default)]
    pub layers: Vec<Layer>,
    /// Looping background sound.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ambient: Option<Sound>,
    #[serde(default)]
    pub captions: Vec<Caption>,
    /// One line shown after the scene appears, e.g. what to tap.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "manifest.ts", optional_fields)]
pub struct Sound {
    pub src: String,
    #[serde(default = "one")]
    pub volume: f32,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "manifest.ts", optional_fields)]
pub struct Caption {
    /// Seconds after the scene starts.
    pub at: f32,
    pub to: f32,
    pub text: String,
}

/// Units: the target image is 1 wide. x right, y out of the image, z towards
/// its bottom edge.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "manifest.ts", optional_fields)]
pub enum Layer {
    #[serde(rename_all = "camelCase")]
    Model {
        src: String,
        #[serde(default)]
        place: Place,
        /// Clip to play; all clips when absent.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        animation: Option<String>,
        /// Longest side after import. The model's own size is kept when absent.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        fit: Option<f32>,
        #[serde(default)]
        enter: Enter,
    },
    #[serde(rename_all = "camelCase")]
    Video {
        src: String,
        #[serde(default)]
        place: Place,
        #[serde(default = "one")]
        width: f32,
        #[serde(default)]
        alpha: Alpha,
        /// Stands up like a cut-out instead of lying in the image plane.
        #[serde(default)]
        standing: bool,
        #[serde(default)]
        looped: bool,
        #[serde(default)]
        enter: Enter,
    },
    #[serde(rename_all = "camelCase")]
    Image {
        src: String,
        #[serde(default)]
        place: Place,
        #[serde(default = "one")]
        width: f32,
        #[serde(default)]
        standing: bool,
        /// Gentle hover, in image widths.
        #[serde(default)]
        float: f32,
        #[serde(default)]
        enter: Enter,
    },
}

fn one() -> f32 {
    1.0
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export, export_to = "manifest.ts")]
pub struct Place {
    pub position: [f32; 3],
    /// Degrees, applied x then y then z.
    pub rotation: [f32; 3],
    pub scale: f32,
}

impl Default for Place {
    fn default() -> Self {
        Self { position: [0.0; 3], rotation: [0.0; 3], scale: 1.0 }
    }
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "manifest.ts")]
pub enum Enter {
    /// Springs up out of the image.
    #[default]
    Pop,
    Fade,
    None,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, TS)]
#[serde(tag = "mode", rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "manifest.ts", optional_fields)]
pub enum Alpha {
    #[default]
    None,
    /// Removes a backdrop colour, e.g. a green screen.
    #[serde(rename_all = "camelCase")]
    Chroma {
        color: String,
        #[serde(default = "tolerance")]
        tolerance: f32,
        #[serde(default = "softness")]
        softness: f32,
    },
    /// Colour in the left half of the frame, matte in the right half.
    SideBySide,
    /// Colour in the upper half, matte in the lower half.
    Stacked,
}

fn tolerance() -> f32 {
    0.32
}
fn softness() -> f32 {
    0.1
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "report.ts")]
pub struct Issue {
    /// File or manifest field the issue is about.
    pub at: String,
    pub message: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "report.ts")]
pub struct Report {
    pub errors: Vec<Issue>,
    pub warnings: Vec<Issue>,
    pub targets: Vec<TargetReport>,
    pub models: Vec<ModelReport>,
    pub files: usize,
    #[ts(type = "number")]
    pub bytes: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "report.ts")]
pub struct TargetReport {
    pub id: String,
    pub stars: f32,
    pub features: usize,
    pub points: usize,
    /// Share of the picture with trackable detail.
    pub coverage: f32,
    /// Share of simulated phone views that locked on.
    pub scan_rate: f32,
    pub width: u32,
    pub height: u32,
    /// `HEAT_N`² detail density values, base64.
    pub heat: String,
    pub advice: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "report.ts")]
pub struct ModelReport {
    pub path: String,
    #[ts(type = "number")]
    pub triangles: u64,
    pub animations: Vec<String>,
}

pub struct Package {
    pub manifest: Manifest,
    pub files: BTreeMap<String, Vec<u8>>,
}

/// What the owner decides while importing a package somebody else made. Fields
/// left out keep what the package says.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export, export_to = "changes.ts", optional_fields)]
pub struct Changes {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slug: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// An empty text takes the work out of its collection.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub collection: Option<String>,
    pub targets: BTreeMap<String, TargetChange>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export, export_to = "changes.ts", optional_fields)]
pub struct TargetChange {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width_mm: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub public: Option<bool>,
}

/// A compiled target next to the pictures derived from its image.
pub struct Compiled {
    pub report: TargetReport,
    pub aspect: f32,
    pub plf: Vec<u8>,
    pub thumb: Vec<u8>,
}

pub type Files = BTreeMap<String, Vec<u8>>;

fn issue(at: impl Into<String>, message: impl Into<String>) -> Issue {
    Issue { at: at.into(), message: message.into() }
}

/// A safe relative path with forward slashes, or None.
pub fn clean_path(p: &str) -> Option<String> {
    let p = p.strip_prefix("./").unwrap_or(p);
    let ok = !p.is_empty()
        && p.len() < 200
        && !p.contains(['\\', ':', '\0', '?', '#', '%', '~'])
        && p.split('/').all(|s| !s.is_empty() && s != "." && s != "..");
    ok.then(|| p.to_string())
}

/// Working files that stay on the author's computer.
pub fn ignored(path: &str) -> bool {
    path.split('/').any(|s| s.starts_with('.') || s.starts_with('_') || matches!(s, "src" | "node_modules" | "Thumbs.db"))
        || matches!(ext(path).as_str(), "blend" | "blend1" | "py" | "md" | "psd" | "kra" | "zip" | "log")
}

fn ext(path: &str) -> String {
    path.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default()
}

pub fn read_dir(dir: &Path) -> Result<Package, Vec<Issue>> {
    fn walk(dir: &Path, prefix: &str, out: &mut Files, total: &mut u64) -> Result<(), Issue> {
        let list = std::fs::read_dir(dir).map_err(|e| issue(prefix, format!("無法讀取資料夾：{e}")))?;
        for f in list.flatten() {
            let path = format!("{prefix}{}", f.file_name().to_string_lossy());
            if ignored(&path) {
                continue;
            }
            if f.path().is_dir() {
                walk(&f.path(), &format!("{path}/"), out, total)?;
                continue;
            }
            *total += f.metadata().map(|m| m.len()).unwrap_or(0);
            if *total > MAX_BYTES {
                return Err(issue(path, format!("套件超過 {} MB 上限", MAX_BYTES >> 20)));
            }
            let data = std::fs::read(f.path()).map_err(|e| issue(path.clone(), format!("無法讀取：{e}")))?;
            out.insert(path, data);
        }
        Ok(())
    }
    let mut files = Files::new();
    walk(dir, "", &mut files, &mut 0).map_err(|e| vec![e])?;
    from_files(files)
}

pub fn read_zip(data: &[u8]) -> Result<Package, Vec<Issue>> {
    let bad = |m: String| vec![issue("zip", m)];
    let mut zip = zip::ZipArchive::new(Cursor::new(data)).map_err(|e| bad(format!("不是有效的 zip 檔：{e}")))?;
    let mut files = Files::new();
    let mut left = MAX_BYTES;
    for i in 0..zip.len() {
        let f = zip.by_index(i).map_err(|e| bad(format!("zip 損壞：{e}")))?;
        if f.is_dir() {
            continue;
        }
        let name = f.name().replace('\\', "/");
        let path = clean_path(&name).ok_or_else(|| bad(format!("不允許的檔案路徑：{name}")))?;
        let mut buf = Vec::new();
        // The size in the header can lie, so cap what is actually read.
        f.take(left + 1).read_to_end(&mut buf).map_err(|e| bad(format!("解壓縮失敗：{e}")))?;
        left = left
            .checked_sub(buf.len() as u64)
            .ok_or_else(|| bad(format!("套件超過 {} MB 上限", MAX_BYTES >> 20)))?;
        files.insert(path, buf);
    }
    // Zipping a folder in Explorer adds that folder as the top level, and
    // unpacking and zipping again adds another.
    let mut homes: Vec<&str> = files.keys().filter_map(|k| k.strip_suffix(MANIFEST)).collect();
    homes.retain(|h| h.is_empty() || h.ends_with('/'));
    if let Some(top) = homes.into_iter().min_by_key(|h| h.len()).map(str::to_string) {
        files = files.into_iter().filter_map(|(k, v)| Some((k.strip_prefix(&top)?.to_string(), v))).collect();
    }
    from_files(files.into_iter().filter(|(k, _)| !ignored(k)).collect())
}

pub fn from_files(files: Files) -> Result<Package, Vec<Issue>> {
    let Some(raw) = files.get(MANIFEST) else {
        return Err(vec![issue(MANIFEST, "套件裡沒有 popleaf.json")]);
    };
    let text = raw.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(raw);
    let manifest: Manifest = serde_json::from_slice(text)
        .map_err(|e| vec![issue(MANIFEST, format!("格式錯誤（第 {} 行第 {} 欄）：{e}", e.line(), e.column()))])?;
    Ok(Package { manifest, files })
}

pub fn write_zip(files: &Files) -> Vec<u8> {
    let mut z = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let opt = zip::write::SimpleFileOptions::default();
    for (path, data) in files {
        // Writes go to memory, so the only failure is a duplicate name, which a map excludes.
        let _ = z.start_file(path.as_str(), opt);
        let _ = z.write_all(data);
    }
    z.finish().map(Cursor::into_inner).unwrap_or_default()
}

pub fn valid_slug(s: &str) -> bool {
    let edge = |c: Option<char>| c.is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit());
    (2..=48).contains(&s.len())
        && edge(s.chars().next())
        && edge(s.chars().last())
        && s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// The parts of a manifest the studio can edit in place.
pub fn check_texts(m: &Manifest) -> Vec<Issue> {
    let mut out = Vec::new();
    if !(1..=60).contains(&m.title.trim().chars().count()) {
        out.push(issue("title", "1 到 60 個字"));
    }
    if m.description.chars().count() > 600 {
        out.push(issue("description", "最多 600 個字"));
    }
    if m.collection.as_deref().is_some_and(|c| !valid_slug(c)) {
        out.push(issue("collection", "規則與 slug 相同"));
    }
    out
}

/// Every file the manifest itself points at, with the field that does.
fn references(m: &Manifest) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> =
        m.targets.iter().enumerate().map(|(i, t)| (format!("targets[{i}].image"), t.image.clone())).collect();
    out.extend(m.cover.clone().map(|c| ("cover".into(), c)));
    out.extend(m.scene.script.clone().map(|c| ("scene.script".into(), c)));
    out.extend(m.scene.ambient.clone().map(|a| ("scene.ambient.src".into(), a.src)));
    out.extend(m.scene.layers.iter().enumerate().map(|(i, l)| {
        let (Layer::Model { src, .. } | Layer::Video { src, .. } | Layer::Image { src, .. }) = l;
        (format!("scene.layers[{i}].src"), src.clone())
    }));
    out
}

impl Package {
    /// The package with the owner's decisions written into its manifest, and
    /// `pictures` (by target id) in place of the ones it came with.
    pub fn with(mut self, changes: Changes, pictures: Files) -> Result<Package, Vec<Issue>> {
        if changes == Changes::default() && pictures.is_empty() {
            return Ok(self);
        }
        let m = &mut self.manifest;
        m.slug = changes.slug.unwrap_or_else(|| m.slug.clone());
        m.title = changes.title.unwrap_or_else(|| m.title.clone());
        if let Some(c) = changes.collection {
            m.collection = Some(c).filter(|c| !c.is_empty());
        }
        let known = |id: &String| m.targets.iter().any(|t| &t.id == id);
        if let Some(id) = changes.targets.keys().chain(pictures.keys()).find(|id| !known(id)) {
            return Err(vec![issue(format!("targets.{id}"), "作品裡沒有這張辨識圖")]);
        }
        for t in &mut m.targets {
            if let Some(c) = changes.targets.get(&t.id) {
                t.width_mm = c.width_mm.unwrap_or(t.width_mm);
                t.public = c.public.unwrap_or(t.public);
            }
        }
        for (id, data) in pictures {
            let kind = images::extension(&data).ok_or_else(|| {
                vec![issue(format!("targets.{id}"), "辨識圖要用 PNG、JPG 或 WebP")]
            })?;
            let path = format!("replaced/{id}.{kind}");
            let old = m.targets.iter_mut().find(|t| t.id == id).map(|t| std::mem::replace(&mut t.image, path.clone()));
            // The old picture may be the cover too, and showing it would give
            // away a target that is no longer there.
            if m.cover == old {
                m.cover = None;
            }
            if let Some(old) = old.filter(|o| *o != path && !references(m).iter().any(|(_, r)| r == o)) {
                self.files.remove(&old);
            }
            self.files.insert(path, data);
        }
        let text = serde_json::to_vec_pretty(&self.manifest).unwrap_or_default();
        self.files.insert(MANIFEST.into(), text);
        Ok(self)
    }

    /// Runs every check and compiles the targets (one to two seconds each).
    pub fn inspect(&self) -> (Report, Vec<Compiled>) {
        let mut r = Report {
            files: self.files.len(),
            bytes: self.files.values().map(|v| v.len() as u64).sum(),
            ..Default::default()
        };
        self.check_manifest(&mut r);
        self.check_files(&mut r);
        let jobs: Vec<_> = (self.manifest.targets.iter().enumerate())
            .filter_map(|(i, t)| self.files.get(&t.image).map(|d| (i, t.id.as_str(), d.as_slice())))
            .collect();
        let results = compile_all(jobs);
        let mut compiled = Vec::new();
        for (i, c) in results {
            let at = format!("targets[{i}].image");
            match c {
                Err(e) => r.errors.push(issue(at, e)),
                Ok(c) => {
                    let s = c.report.stars;
                    let why = c.report.advice.join("；");
                    if s < MIN_STARS {
                        r.errors.push(issue(at, format!("辨識度 {s} 星，低於 {MIN_STARS} 星，手機很難鎖定。{why}")));
                    } else if s < GOOD_STARS {
                        r.warnings.push(issue(at, format!("辨識度 {s} 星，建議 {GOOD_STARS} 星以上。{why}")));
                    }
                    r.targets.push(c.report.clone());
                    compiled.push(c);
                }
            }
        }
        for (i, a) in compiled.iter().enumerate() {
            for b in &compiled[i + 1..] {
                if same_image(&a.plf, &b.plf) {
                    let m = format!("與「{}」是同一張圖，會互相搶辨識", a.report.id);
                    r.errors.push(issue(format!("targets.{}", b.report.id), m));
                }
            }
        }
        (r, compiled)
    }

    fn check_manifest(&self, r: &mut Report) {
        let m = &self.manifest;
        r.errors.extend(check_texts(m));
        let mut err = |at: &str, msg: String| r.errors.push(issue(at, msg));
        if m.schema != SCHEMA {
            err("schema", format!("目前支援的版本是 {SCHEMA}"));
        }
        if !valid_slug(&m.slug) {
            err("slug", "只能用小寫英文、數字與連字號，2 到 48 個字，頭尾不可為連字號".into());
        }
        // Would hide the studio address new works are posted to.
        if m.slug == "import" {
            err("slug", "「import」保留給系統使用，請換一個".into());
        }
        if !(1..=20).contains(&m.targets.len()) {
            err("targets", "一個作品要有 1 到 20 張辨識圖".into());
        }
        let mut ids = BTreeSet::new();
        for (i, t) in m.targets.iter().enumerate() {
            if !valid_slug(&t.id) {
                err(&format!("targets[{i}].id"), "規則與 slug 相同".into());
            }
            if !ids.insert(&t.id) {
                err(&format!("targets[{i}].id"), format!("「{}」重複", t.id));
            }
            if !(10.0..=20_000.0).contains(&t.width_mm) {
                err(&format!("targets[{i}].widthMm"), "印刷寬度要在 10 到 20000 公釐之間".into());
            }
        }
        if m.scene.script.is_none() && m.scene.layers.is_empty() {
            err("scene", "要有 script 或至少一個 layer".into());
        }
        if m.scene.layers.len() > 40 {
            err("scene.layers", "最多 40 個".into());
        }
        for (i, l) in m.scene.layers.iter().enumerate() {
            let (Layer::Model { place, .. } | Layer::Video { place, .. } | Layer::Image { place, .. }) = l;
            if !place.scale.is_finite() || place.scale <= 0.0 {
                err(&format!("scene.layers[{i}].place.scale"), "必須大於 0".into());
            }
            if let Layer::Video { alpha: Alpha::Chroma { color, .. }, .. } = l {
                let hex = color.strip_prefix('#').unwrap_or("");
                if hex.len() != 6 || !hex.chars().all(|c| c.is_ascii_hexdigit()) {
                    err(&format!("scene.layers[{i}].alpha.color"), "請用 #rrggbb".into());
                }
            }
        }
        for (i, c) in m.scene.captions.iter().enumerate() {
            if c.at.is_nan() || c.to.is_nan() || c.at < 0.0 || c.to <= c.at {
                err(&format!("scene.captions[{i}]"), "to 必須大於 at".into());
            }
        }
        for (at, path) in references(m) {
            if clean_path(&path).as_deref() != Some(path.as_str()) {
                err(&at, format!("路徑「{path}」不合規則，請用套件內的相對路徑"));
            } else if !self.files.contains_key(&path) {
                err(&at, format!("套件裡沒有「{path}」"));
            }
        }
    }

    fn check_files(&self, r: &mut Report) {
        if self.files.len() > MAX_FILES {
            r.errors.push(issue("files", format!("檔案數超過 {MAX_FILES}")));
        }
        if r.bytes > HEAVY_BYTES {
            let mb = r.bytes as f32 / 1048576.0;
            r.warnings.push(issue("files", format!("套件 {mb:.1} MB，行動網路載入會偏久，建議 25 MB 以內")));
        }
        let mut triangles = 0;
        for (path, data) in &self.files {
            let e = ext(path);
            if !ALLOWED.contains(&e.as_str()) {
                r.errors.push(issue(path.clone(), format!("不支援 .{e} 檔")));
                continue;
            }
            match e.as_str() {
                "glb" => match inspect_glb(data) {
                    Ok((m, heavy)) => {
                        triangles += m.triangles;
                        if heavy > 0 {
                            let t = format!("有 {heavy} 張貼圖超過 4 MB，建議縮小或改 WebP");
                            r.warnings.push(issue(path.clone(), t));
                        }
                        r.models.push(ModelReport { path: path.clone(), ..m });
                    }
                    Err(e) => r.errors.push(issue(path.clone(), e)),
                },
                "js" | "mjs" => {
                    let text = String::from_utf8_lossy(data);
                    if text.contains("http://") || text.contains("https://") {
                        let m = "含外部網址；公開頁只允許載入套件內的檔案，外部資源會被瀏覽器擋下";
                        r.warnings.push(issue(path.clone(), m));
                    }
                    if self.manifest.scene.script.as_deref() == Some(path) && !text.contains("export default") {
                        r.errors.push(issue(path.clone(), "場景腳本要用 export default 匯出場景函式"));
                    }
                }
                _ => {}
            }
        }
        if triangles > HEAVY_TRIANGLES {
            r.warnings.push(issue("models", format!("模型共 {triangles} 個三角形，中階手機可能掉格，建議 25 萬以內")));
        }
    }
}

/// Builds the tracker data for one image and predicts how well it scans.
type Job<'a> = (usize, &'a str, &'a [u8]);

#[cfg(not(target_arch = "wasm32"))]
fn compile_all(jobs: Vec<Job>) -> Vec<(usize, Result<Compiled, String>)> {
    std::thread::scope(|s| {
        let running: Vec<_> = jobs.into_iter().map(|(i, id, d)| (i, s.spawn(move || compile(id, d)))).collect();
        let lost = |_| Err("圖片分析失敗".to_string());
        running.into_iter().map(|(i, j)| (i, j.join().unwrap_or_else(lost))).collect()
    })
}

/// There are no threads in the author kit.
#[cfg(target_arch = "wasm32")]
fn compile_all(jobs: Vec<Job>) -> Vec<(usize, Result<Compiled, String>)> {
    jobs.into_iter().map(|(i, id, d)| (i, compile(id, d))).collect()
}

pub fn compile(id: &str, data: &[u8]) -> Result<Compiled, String> {
    let img = images::decode(data)?;
    let (w, h) = (img.width(), img.height());
    if w.min(h) < 240 {
        return Err(format!("圖片只有 {w}×{h}，短邊至少 240 px，建議 1000 px 以上"));
    }
    if w.max(h) > w.min(h) * 4 {
        return Err("圖片太細長，長寬比要在 4:1 以內".into());
    }
    let target = Target::compile(&images::gray(&img));
    let s = rating::rate(&target);
    Ok(Compiled {
        report: TargetReport {
            id: id.to_string(),
            stars: s.stars,
            features: s.features,
            points: s.points,
            coverage: s.coverage,
            scan_rate: s.scan_rate,
            width: w,
            height: h,
            advice: advice(&s, w.min(h)),
            heat: base64::engine::general_purpose::STANDARD.encode(&s.heat),
        },
        aspect: target.aspect() as f32,
        plf: target.to_bytes(),
        thumb: images::thumbnail(&img),
    })
}

fn advice(s: &rating::Rating, short: u32) -> Vec<String> {
    let mut out = Vec::new();
    if s.features < 900 || s.points < 120 {
        out.push("加入清楚的線條、文字或圖案，避免大片漸層與留白".to_string());
    }
    if s.coverage < 0.4 && s.points >= 120 {
        out.push("細節集中在局部，讓圖案分布到四個角落".to_string());
    }
    if s.scan_rate < 0.8 {
        out.push("斜看或拉遠時容易失去辨識，提高明暗對比".to_string());
    }
    if short < 700 {
        out.push("換解析度更高的原圖".to_string());
    }
    out
}

/// Whether two compiled targets show the same picture.
pub fn same_image(a: &[u8], b: &[u8]) -> bool {
    match (Target::from_bytes(a), Target::from_bytes(b)) {
        (Some(a), Some(b)) => rating::same_image(&a, &b),
        _ => false,
    }
}

/// Triangle count, clip names and the number of oversized textures in a GLB.
fn inspect_glb(data: &[u8]) -> Result<(ModelReport, usize), String> {
    let word = |at: usize| data.get(at..at + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
    if data.get(..4) != Some(b"glTF") {
        return Err("不是有效的 GLB 檔".into());
    }
    let json = word(12).and_then(|n| data.get(20..20 + n)).ok_or("GLB 檔不完整")?;
    let v: Value = serde_json::from_slice(json).map_err(|e| format!("GLB 內容損壞：{e}"))?;
    let list = |k: &str| v[k].as_array().cloned().unwrap_or_default();
    let accessors = list("accessors");
    let count = |i: &Value| i.as_u64().and_then(|i| accessors.get(i as usize)).and_then(|a| a["count"].as_u64());
    let mesh_triangles: Vec<u64> = list("meshes")
        .iter()
        .map(|m| {
            let prims = m["primitives"].as_array().cloned().unwrap_or_default();
            prims.iter().filter_map(|p| count(&p["indices"]).or(count(&p["attributes"]["POSITION"]))).sum::<u64>() / 3
        })
        .collect();
    let triangles =
        list("nodes").iter().filter_map(|n| mesh_triangles.get(n["mesh"].as_u64()? as usize)).sum::<u64>();
    let views = list("bufferViews");
    let heavy = list("images")
        .iter()
        .filter_map(|i| views.get(i["bufferView"].as_u64()? as usize)?["byteLength"].as_u64())
        .filter(|n| *n > HEAVY_TEXTURE)
        .count();
    if list("images").iter().chain(&list("buffers")).any(|i| i["uri"].is_string()) {
        return Err("GLB 引用了外部檔案，匯出時請選擇內嵌（glTF Binary）".into());
    }
    let animations =
        list("animations").iter().map(|a| a["name"].as_str().unwrap_or("未命名").to_string()).collect();
    Ok((ModelReport { path: String::new(), triangles, animations }, heavy))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_stay_inside_the_package() {
        assert_eq!(clean_path("./a/b.png").as_deref(), Some("a/b.png"));
        for p in ["../x", "a/../b", "/abs", "C:/x", "a\\b", "", "a//b", "a/%2e%2e/b"] {
            assert_eq!(clean_path(p), None, "{p}");
        }
    }

    #[test]
    fn slugs() {
        assert!(valid_slug("red-hood-2"));
        for s in ["a", "-ab", "ab-", "Ab", "a b", "小紅帽"] {
            assert!(!valid_slug(s), "{s}");
        }
    }

    #[test]
    fn typos_and_missing_files_are_reported() {
        let files = |json: &str| Files::from([(MANIFEST.to_string(), json.as_bytes().to_vec())]);
        let typo = r#"{"schema":1,"slug":"ab","title":"x","targets":[],"scene":{"scirpt":"a.js"}}"#;
        assert!(from_files(files(typo)).err().unwrap()[0].message.contains("scirpt"));
        let gone = r#"{"schema":1,"slug":"ab","title":"x","targets":[{"id":"aa","image":"t.png"}],
            "scene":{"layers":[{"type":"model","src":"../m.glb"}]}}"#;
        let (r, _) = from_files(files(gone)).ok().unwrap().inspect();
        let at: Vec<&str> = r.errors.iter().map(|e| e.at.as_str()).collect();
        assert_eq!(at, ["targets[0].image", "scene.layers[0].src"]);
    }

    #[test]
    fn zip_with_top_folder_and_escape() {
        let manifest = br#"{"schema":1,"slug":"ab","title":"x","targets":[],"scene":{}}"#.to_vec();
        let inner = write_zip(&Files::from([
            ("work/popleaf.json".into(), manifest.clone()),
            ("work/src/model.py".into(), b"x".to_vec()),
            ("work/a.png".into(), b"x".to_vec()),
        ]));
        let p = read_zip(&inner).ok().unwrap();
        assert_eq!(p.files.keys().collect::<Vec<_>>(), ["a.png", "popleaf.json"]);
        let evil = write_zip(&Files::from([(MANIFEST.into(), manifest), ("../evil.js".into(), vec![1])]));
        assert!(read_zip(&evil).is_err());
    }
}
