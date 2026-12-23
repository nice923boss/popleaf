//! `popleaf`: what Claude Code and scripts use to check, upload and publish
//! works on this computer.
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use popleaf_server::package::{self, Issue, Package, Report, TargetReport};
use popleaf_server::works::{Imported, PreviewLink, WorkCard, WorkDetail};
use popleaf_server::{auth, db, logger, start, tunnel, Config};
use serde::de::DeserializeOwned;
use serde_json::{json, Value};

const HELP: &str = "\
Popleaf 指令列：檢查、上架與管理 AR 作品

用法：popleaf <指令> [參數] [選項]

製作
  new <資料夾> --image <圖片>     建立作品範本（可加 --title 標題 --slug 網址代號 --posture wall 貼牆 --public）
  rate <圖片>                     評估圖片好不好辨識（0 到 5 星）
  check <資料夾或 zip>            檢查整個作品，不上傳
  pack <資料夾> [輸出.popleaf]    檢查後打包成一個檔案，給別台電腦的後台匯入

上架（需要 Popleaf 正在執行，且已在後台「Claude Code」頁授權）
  push <資料夾或 zip>             上傳成草稿並給預覽連結（--note 備註，--publish 直接發布）
  publish <slug>                  發布最新版（--version N 指定版本，可用來回復舊版）
  unpublish <slug>                下架，作品保留
  preview <slug>                  產生 24 小時有效的預覽連結（--version N）
  list                            列出所有作品
  show <slug>                     看單一作品的版本與數據
  edit <slug>                     改文字（--title、--description、--collection、--listed yes|no）
  collection <slug> --title 名稱  建立或修改場域（--description 說明）
  export <slug> <輸出.popleaf>    下載作品套件（--version N）
  status                          看伺服器與對外網址狀態

本機維護
  tunnel-setup <網域>             建立專屬 Cloudflare 通道並把網域指過來（--replace 換掉既有 DNS 紀錄）
  serve                           前景執行伺服器（--home 資料夾，--public-port、--studio-port）
  reset-password                  忘記管理密碼時清除，之後在後台重新設定

選項
  --json                          以 JSON 輸出，給程式讀

環境變數
  POPLEAF_TOKEN                   改用這把金鑰，不讀 data/claude-code.key
  POPLEAF_STUDIO                  後台位址，預設 http://127.0.0.1:28561
  POPLEAF_HOME                    Popleaf 資料夾位置
";

const FLAGS: &[&str] = &["json", "publish", "public", "help", "replace"];

struct Args {
    words: Vec<String>,
    options: Vec<(String, String)>,
}

impl Args {
    fn parse(raw: impl Iterator<Item = String>) -> Result<Self, String> {
        let (mut words, mut options) = (Vec::new(), Vec::new());
        let mut raw = raw.peekable();
        while let Some(a) = raw.next() {
            let Some(name) = a.strip_prefix("--") else {
                if a.starts_with('-') && a != "-h" {
                    return Err(format!("沒有 {a} 這個選項，用 popleaf help 看說明"));
                }
                words.push(if a == "-h" { "help".into() } else { a });
                continue;
            };
            if FLAGS.contains(&name) {
                options.push((name.to_string(), String::new()));
            } else if let Some((k, v)) = name.split_once('=') {
                options.push((k.to_string(), v.to_string()));
            } else {
                let v = raw.next().ok_or_else(|| format!("--{name} 後面要接內容"))?;
                options.push((name.to_string(), v));
            }
        }
        Ok(Self { words, options })
    }

    fn get(&self, name: &str) -> Option<&str> {
        self.options.iter().rev().find(|(k, _)| k == name).map(|(_, v)| v.as_str())
    }

    fn has(&self, name: &str) -> bool {
        self.get(name).is_some()
    }

    fn word(&self, i: usize, what: &str) -> Result<&str, String> {
        self.words.get(i).map(String::as_str).ok_or_else(|| format!("缺少{what}，用 popleaf help 看說明"))
    }

    fn number<T: std::str::FromStr>(&self, name: &str) -> Result<Option<T>, String> {
        self.get(name).map(|v| v.parse().map_err(|_| format!("--{name} 要是數字"))).transpose()
    }

    /// Refuses misspelled options instead of ignoring them.
    fn only(&self, allowed: &[&str]) -> Result<(), String> {
        let odd = self.options.iter().find(|(k, _)| k != "json" && !allowed.contains(&k.as_str()));
        odd.map_or(Ok(()), |(k, _)| Err(format!("這個指令沒有 --{k} 選項")))
    }
}

/// Percent-encodes a query value.
fn enc(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

struct Studio {
    base: String,
    token: String,
}

impl Studio {
    fn connect(config: &Config) -> Result<Self, String> {
        let base = std::env::var("POPLEAF_STUDIO").unwrap_or_else(|_| config.studio_url());
        let token = std::env::var("POPLEAF_TOKEN").or_else(|_| std::fs::read_to_string(config.key_file())).map_err(|_| {
            format!("還沒有授權。請在後台 {base} 的「Claude Code」頁按「授權這台電腦」（金鑰會寫到 {}）", config.key_file().display())
        })?;
        Ok(Self { base: base.trim_end_matches('/').to_string(), token: token.trim().to_string() })
    }

    fn call(&self, method: &str, path: &str, body: Body) -> Result<ureq::Response, String> {
        let req = ureq::request(method, &format!("{}{path}", self.base)).set("authorization", &format!("Bearer {}", self.token));
        let sent = match body {
            Body::None => req.call(),
            Body::Json(v) => req.send_json(v),
            Body::Zip(z) => req.set("content-type", "application/zip").send_bytes(&z),
        };
        sent.map_err(|e| match e {
            ureq::Error::Transport(_) => format!("連不上 {}，請先執行 start.bat 開啟 Popleaf", self.base),
            ureq::Error::Status(code, r) => {
                let v: Value = r.into_json().unwrap_or_default();
                let e = &v["error"];
                let issues: Vec<Issue> = serde_json::from_value(e["detail"].clone()).unwrap_or_default();
                let lines: String = issues.iter().map(|i| format!("\n  ✗ {}：{}", i.at, i.message)).collect();
                format!("{}{lines}", e["message"].as_str().map(String::from).unwrap_or(format!("伺服器回應 {code}")))
            }
        })
    }

    fn json<T: DeserializeOwned>(&self, method: &str, path: &str, body: Body) -> Result<T, String> {
        self.call(method, path, body)?.into_json().map_err(|e| format!("看不懂伺服器的回應：{e}"))
    }
}

enum Body {
    None,
    Json(Value),
    Zip(Vec<u8>),
}

fn load(path: &str) -> Result<Package, String> {
    let p = Path::new(path);
    let read = if p.is_dir() {
        package::read_dir(p)
    } else {
        package::read_zip(&std::fs::read(p).map_err(|e| format!("無法讀取 {path}：{e}"))?)
    };
    read.map_err(|issues| issues.iter().map(|i| format!("{}：{}", i.at, i.message)).collect::<Vec<_>>().join("\n"))
}

fn mb(bytes: u64) -> String {
    format!("{:.1} MB", bytes as f64 / 1048576.0)
}

fn target_line(t: &TargetReport) -> String {
    let full = t.stars.round() as usize;
    let advice = if t.advice.is_empty() { String::new() } else { format!("\n    建議：{}", t.advice.join("；")) };
    format!(
        "  {} {:.1} 星  {}  {}×{}  特徵 {}  模擬掃描成功率 {:.0}%{advice}",
        "★".repeat(full) + &"☆".repeat(5usize.saturating_sub(full)),
        t.stars,
        t.id,
        t.width,
        t.height,
        t.features,
        t.scan_rate * 100.0
    )
}

fn print_report(r: &Report) {
    println!("{} 個檔案，共 {}", r.files, mb(r.bytes));
    if !r.targets.is_empty() {
        println!("辨識圖：");
        r.targets.iter().for_each(|t| println!("{}", target_line(t)));
    }
    for m in &r.models {
        let clips = if m.animations.is_empty() { "無動畫".into() } else { format!("動畫 {}", m.animations.join("、")) };
        println!("  模型 {}：{} 個三角形，{clips}", m.path, m.triangles);
    }
    r.errors.iter().for_each(|i| println!("  ✗ {}：{}", i.at, i.message));
    r.warnings.iter().for_each(|i| println!("  ! {}：{}", i.at, i.message));
}

fn card_line(c: &WorkCard) -> String {
    let state = match (c.trashed, c.live) {
        (true, _) => "垃圾桶".to_string(),
        (_, Some(v)) if v == c.latest => format!("已發布 v{v}"),
        (_, Some(v)) => format!("已發布 v{v}（最新草稿 v{}）", c.latest),
        _ => format!("草稿 v{}", c.latest),
    };
    let hidden = if c.live.is_some() && !c.listed { "，首頁網址掃不到" } else { "" };
    format!("{}  {}  {state}{hidden}  {:.1} 星  30 天開啟 {}、掃到 {}", c.slug, c.title, c.stars, c.opens, c.finds)
}

fn show_json(v: impl serde::Serialize) {
    println!("{}", serde_json::to_string_pretty(&v).unwrap_or_default());
}

fn new_work(args: &Args) -> Result<(), String> {
    args.only(&["image", "title", "slug", "posture", "public"])?;
    let posture = args.get("posture").unwrap_or("table");
    let script: &str = match posture {
        "table" => include_str!("../../../kit/template/scene.js"),
        "wall" => include_str!("../../../kit/template/scene-wall.js"),
        _ => return Err("--posture 只能是 table（平放）或 wall（貼牆）".into()),
    };
    let dir = PathBuf::from(args.word(1, "資料夾")?);
    let image = PathBuf::from(args.get("image").ok_or("請用 --image 指定辨識圖")?);
    if dir.join(package::MANIFEST).exists() {
        return Err(format!("{} 裡已經有作品", dir.display()));
    }
    let name = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let slug = args.get("slug").unwrap_or(&name).to_string();
    if !package::valid_slug(&slug) {
        return Err(format!("「{slug}」不能當網址代號，請用 --slug 指定（小寫英文、數字、連字號）"));
    }
    let data = std::fs::read(&image).map_err(|e| format!("無法讀取 {}：{e}", image.display()))?;
    let rated = package::compile("card", &data)?.report;
    let ext = image.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or("png".into());
    let file = format!("images/target.{ext}");
    let manifest = json!({
        "schema": package::SCHEMA,
        "slug": slug,
        "title": args.get("title").unwrap_or(&name),
        "description": "",
        "targets": [{ "id": "card", "image": file, "widthMm": 150, "public": args.has("public") }],
        "scene": { "posture": posture, "script": "scene.js", "captions": [], "hint": "點一下看看" },
    });
    let write = |name: &str, data: &[u8]| std::fs::write(dir.join(name), data).map_err(|e| format!("無法寫入：{e}"));
    std::fs::create_dir_all(dir.join("images")).map_err(|e| format!("無法建立資料夾：{e}"))?;
    write(&file, &data)?;
    write(package::MANIFEST, serde_json::to_string_pretty(&manifest).unwrap_or_default().as_bytes())?;
    write("scene.js", script.as_bytes())?;
    println!("已建立 {}\n{}", dir.display(), target_line(&rated));
    Ok(())
}

fn push(args: &Args, studio: &Studio) -> Result<(), String> {
    args.only(&["note", "publish"])?;
    let p = load(args.word(1, "資料夾或 zip")?)?;
    let publish = args.has("publish");
    let query = format!("?publish={}&note={}", publish as u8, enc(args.get("note").unwrap_or("")));
    let zip = package::write_zip(&p.files);
    let done: Imported = studio.json("POST", &format!("/api/works/import{query}"), Body::Zip(zip))?;
    let link: Option<PreviewLink> = if done.published {
        None
    } else {
        Some(studio.json("POST", &format!("/api/works/{}/preview", done.slug), Body::None)?)
    };
    if args.has("json") {
        show_json(json!({ "work": done, "preview": link }));
        return Ok(());
    }
    print_report(&done.report);
    println!("{} v{} {}", done.slug, done.version, if done.published { "已發布" } else { "已存成草稿" });
    match link {
        None => println!("公開網址：{}", done.url),
        Some(l) => {
            println!("手機預覽：{}\n本機預覽：{}&view=stage", l.url, l.local_url);
            println!("確認後發布：popleaf publish {}", done.slug);
        }
    }
    Ok(())
}

fn serve(args: &Args) -> Result<(), String> {
    args.only(&["home", "public-port", "studio-port", "metrics-port"])?;
    let base = Config::at(&args.get("home").map(PathBuf::from).unwrap_or_else(Config::home));
    let config = Config {
        public_port: args.number("public-port")?.unwrap_or(base.public_port),
        studio_port: args.number("studio-port")?.unwrap_or(base.studio_port),
        metrics_port: args.number("metrics-port")?.unwrap_or(base.metrics_port),
        ..base
    };
    logger::init(&config.data, true).map_err(|e| format!("無法寫入紀錄檔：{e}"))?;
    let rt = tokio::runtime::Runtime::new().map_err(|e| e.to_string())?;
    rt.block_on(async {
        let running = start(config).await.map_err(|e| format!("無法啟動：{e}"))?;
        println!("後台 {}\n前台 {}\n按 Ctrl+C 結束", running.app.config.studio_url(), running.app.config.local_public_url());
        let _ = tokio::signal::ctrl_c().await;
        running.stop();
        Ok(())
    })
}

fn run(args: &Args) -> Result<ExitCode, String> {
    let config = Config::at(&Config::home());
    let as_json = args.has("json");
    let ok = Ok(ExitCode::SUCCESS);
    match args.words.first().map(String::as_str).unwrap_or("help") {
        _ if args.has("help") => print!("{HELP}"),
        "help" => print!("{HELP}"),
        "new" => new_work(args)?,
        "rate" => {
            args.only(&[])?;
            let path = args.word(1, "圖片")?;
            let data = std::fs::read(path).map_err(|e| format!("無法讀取 {path}：{e}"))?;
            let r = package::compile("image", &data)?.report;
            if as_json { show_json(&r) } else { println!("{}", target_line(&r)) }
        }
        "tunnel-setup" => {
            args.only(&["replace"])?;
            let host = args.word(1, "網域")?;
            tunnel::set_up(&config, host, args.has("replace"))?;
            println!("設定完成：https://{host}\n重新啟動 Popleaf 後生效。tunnel 資料夾裡的 json 是通道鑰匙，不要傳給別人。");
        }
        "check" => {
            args.only(&[])?;
            let (r, _) = load(args.word(1, "資料夾或 zip")?)?.inspect();
            if as_json { show_json(&r) } else { print_report(&r) }
            if !r.errors.is_empty() {
                return Ok(ExitCode::from(2));
            }
            if !as_json {
                println!("可以上架");
            }
        }
        "pack" => {
            args.only(&[])?;
            let package = load(args.word(1, "作品資料夾")?)?;
            let (r, _) = package.inspect();
            if as_json { show_json(&r) } else { print_report(&r) }
            if !r.errors.is_empty() {
                return Ok(ExitCode::from(2));
            }
            let own = format!("{}.popleaf", package.manifest.slug);
            let out = args.words.get(2).unwrap_or(&own);
            let mut file = std::fs::File::create_new(out).map_err(|e| format!("無法建立 {out}：{e}"))?;
            file.write_all(&package::write_zip(&package.files)).map_err(|e| format!("寫入失敗：{e}"))?;
            if !as_json {
                println!("已打包成 {out}");
            }
        }
        "serve" => serve(args)?,
        "reset-password" => {
            let conn = db::open(&config.data.join("popleaf.db")).map_err(|e| e.to_string())?;
            auth::forget_password(&conn).map_err(|e| e.to_string())?;
            println!("已清除，請到 {} 設定新密碼", config.studio_url());
        }
        other => return with_studio(other, args, &Studio::connect(&config)?, as_json),
    }
    ok
}

fn with_studio(command: &str, args: &Args, studio: &Studio, as_json: bool) -> Result<ExitCode, String> {
    let version = args.number::<u32>("version")?.map(|v| format!("?version={v}")).unwrap_or_default();
    let slug = || args.word(1, "作品的 slug").map(enc);
    match command {
        "push" => push(args, studio)?,
        "publish" | "unpublish" => {
            args.only(&["version"])?;
            let d: WorkDetail = studio.json("POST", &format!("/api/works/{}/{command}{version}", slug()?), Body::None)?;
            if as_json {
                show_json(&d.card);
            } else {
                println!("{}", card_line(&d.card));
                if d.card.live.is_some() {
                    println!("公開網址：{}", d.url);
                }
            }
        }
        "preview" => {
            args.only(&["version"])?;
            let l: PreviewLink = studio.json("POST", &format!("/api/works/{}/preview{version}", slug()?), Body::None)?;
            if as_json { show_json(&l) } else { println!("手機：{}\n本機：{}&view=stage", l.url, l.local_url) }
        }
        "list" => {
            args.only(&[])?;
            let list: Vec<WorkCard> = studio.json("GET", "/api/works", Body::None)?;
            if as_json {
                show_json(&list);
            } else if list.is_empty() {
                println!("還沒有作品");
            } else {
                list.iter().for_each(|c| println!("{}", card_line(c)));
            }
        }
        "show" => {
            args.only(&[])?;
            let d: WorkDetail = studio.json("GET", &format!("/api/works/{}", slug()?), Body::None)?;
            if as_json {
                show_json(&d);
                return Ok(ExitCode::SUCCESS);
            }
            println!("{}\n{}", card_line(&d.card), d.url);
            d.versions.iter().for_each(|v| println!("  v{}  {}  {}  {}", v.number, mb(v.bytes), v.author, v.note));
            print_report(&d.report);
        }
        "edit" => {
            args.only(&["title", "description", "collection", "listed"])?;
            let texts = ["title", "description", "collection"].into_iter().filter_map(|k| Some((k.to_string(), json!(args.get(k)?))));
            let listed = args.get("listed").map(|v| match v {
                "yes" => Ok(("listed".to_string(), json!(true))),
                "no" => Ok(("listed".to_string(), json!(false))),
                _ => Err("--listed 只能是 yes 或 no".to_string()),
            });
            let body: serde_json::Map<String, Value> = texts.chain(listed.transpose()?).collect();
            if body.is_empty() {
                return Err("沒有指定要改什麼".into());
            }
            let d: WorkDetail = studio.json("PATCH", &format!("/api/works/{}", slug()?), Body::Json(body.into()))?;
            if as_json { show_json(&d.card) } else { println!("{}", card_line(&d.card)) }
        }
        "collection" => {
            args.only(&["title", "description"])?;
            let title = args.get("title").ok_or("請用 --title 指定場域名稱")?;
            let body = json!({ "slug": args.word(1, "場域的 slug")?, "title": title, "description": args.get("description").unwrap_or("") });
            studio.call("PUT", "/api/collections", Body::Json(body))?;
            println!("場域「{title}」已儲存");
        }
        "export" => {
            args.only(&["version"])?;
            let out = args.word(2, "輸出檔名")?;
            let r = studio.call("GET", &format!("/api/works/{}/export{version}", slug()?), Body::None)?;
            let mut file = std::fs::File::create_new(out).map_err(|e| format!("無法建立 {out}：{e}"))?;
            std::io::copy(&mut r.into_reader(), &mut file).map_err(|e| format!("下載中斷：{e}"))?;
            println!("已存到 {out}");
        }
        "status" => {
            args.only(&[])?;
            let state: Value = studio.json("GET", "/api/state", Body::None)?;
            let tunnel: Value = studio.json("GET", "/api/tunnel", Body::None)?;
            if as_json {
                show_json(json!({ "server": state, "tunnel": tunnel }));
                return Ok(ExitCode::SUCCESS);
            }
            let t = match tunnel["state"].as_str() {
                Some("online") => "已連線",
                Some("connecting") => "連線中",
                Some("off") => "已關閉",
                _ => "尚未設定",
            };
            println!("Popleaf {}\n公開網址：{}\n對外通道：{t}", state["version"].as_str().unwrap_or("?"), state["publicUrl"].as_str().unwrap_or("?"));
            if let Some(p) = tunnel["problem"].as_str() {
                println!("最近的問題：{p}");
            }
        }
        other => return Err(format!("沒有「{other}」這個指令，用 popleaf help 看說明")),
    }
    Ok(ExitCode::SUCCESS)
}

/// Lets Chinese text through on consoles that still use code page 950.
#[cfg(windows)]
fn utf8_console() {
    extern "system" {
        fn SetConsoleOutputCP(id: u32) -> i32;
    }
    // SAFETY: plain Win32 call without pointers.
    unsafe { SetConsoleOutputCP(65001) };
}
#[cfg(not(windows))]
fn utf8_console() {}

fn main() -> ExitCode {
    utf8_console();
    let done = Args::parse(std::env::args().skip(1)).and_then(|a| run(&a));
    done.unwrap_or_else(|e| {
        eprintln!("錯誤：{e}");
        ExitCode::FAILURE
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(s: &str) -> Args {
        Args::parse(s.split(' ').map(String::from)).ok().unwrap()
    }

    #[test]
    fn options_and_words() {
        let a = args("push works/ab --note 初版 --publish --json");
        assert_eq!((a.words.len(), a.get("note"), a.has("publish"), a.has("json")), (2, Some("初版"), true, true));
        assert!(a.only(&["note"]).is_err());
        assert!(Args::parse(["--note".to_string()].into_iter()).is_err());
        assert!(Args::parse(["pack", "a", "-o"].map(String::from).into_iter()).is_err());
        assert_eq!(enc("初 a&b"), "%E5%88%9D%20a%26b");
    }
}
