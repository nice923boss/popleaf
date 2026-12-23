//! Talks to a running server over real sockets, the way browsers, the CLI and
//! the tunnel do.
use std::collections::BTreeMap;
use std::io::{Cursor, Read};
use std::sync::OnceLock;

use popleaf_server::{package, start, Config, Running};
use serde_json::{json, Value};

const PASSWORD: &str = "test-only-Passw0rd";
const TITLE: &str = "作品 ab";

struct Site {
    public: String,
    studio: String,
    cookie: String,
    running: Running,
    _dir: tempfile::TempDir,
}

/// Status, headers of interest and body of a response.
struct Reply {
    status: u16,
    headers: BTreeMap<String, String>,
    body: Vec<u8>,
}

impl Reply {
    fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap_or_else(|_| panic!("not JSON: {}", self.text()))
    }
    fn text(&self) -> String {
        String::from_utf8_lossy(&self.body).into_owned()
    }
    fn code(&self) -> String {
        self.json()["error"]["code"].as_str().unwrap_or("").to_string()
    }
    fn header(&self, name: &str) -> &str {
        self.headers.get(name).map(String::as_str).unwrap_or("")
    }
}

fn send(method: &str, url: &str, headers: &[(&str, &str)], body: &[u8]) -> Reply {
    let agent = ureq::AgentBuilder::new().redirects(0).build();
    let req = headers.iter().fold(agent.request(method, url), |r, (k, v)| r.set(k, v));
    let r = match if body.is_empty() { req.call() } else { req.send_bytes(body) } {
        Ok(r) | Err(ureq::Error::Status(_, r)) => r,
        Err(e) => panic!("{method} {url}: {e}"),
    };
    let headers = r.headers_names().into_iter().filter_map(|n| Some((n.clone(), r.header(&n)?.to_string()))).collect();
    let status = r.status();
    let mut body = Vec::new();
    r.into_reader().read_to_end(&mut body).unwrap();
    Reply { status, headers, body }
}

impl Site {
    async fn open() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let config = Config { public_port: 0, studio_port: 0, metrics_port: 0, ..Config::at(dir.path()) };
        let running = start(config).await.unwrap();
        let c = &running.app.config;
        let (public, studio) = (c.local_public_url(), format!("http://127.0.0.1:{}", c.studio_port));
        let setup = format!("{studio}/api/setup");
        let body = json!({ "password": PASSWORD }).to_string();
        let r = tokio::task::spawn_blocking(move || {
            send("POST", &setup, &[("content-type", "application/json")], body.as_bytes())
        })
        .await
        .unwrap();
        assert_eq!(r.status, 204);
        assert!(r.header("set-cookie").contains("HttpOnly; SameSite=Strict"));
        let cookie = r.header("set-cookie").split(';').next().unwrap().to_string();
        Site { public, studio, cookie, running, _dir: dir }
    }

    fn owner(&self, method: &str, path: &str, body: Value) -> Reply {
        let text = if body.is_null() { String::new() } else { body.to_string() };
        let h = [("cookie", self.cookie.as_str()), ("content-type", "application/json")];
        send(method, &format!("{}{path}", self.studio), &h, text.as_bytes())
    }

    fn token(&self, token: &str, method: &str, path: &str, body: &[u8]) -> Reply {
        let auth = format!("Bearer {token}");
        send(method, &format!("{}{path}", self.studio), &[("authorization", &auth)], body)
    }

    fn new_token(&self, can_publish: bool) -> String {
        let r = self.owner("POST", "/api/tokens", json!({ "name": "test", "canPublish": can_publish }));
        r.json()["token"].as_str().unwrap().to_string()
    }

    fn upload(&self, query: &str, zip: &[u8]) -> Reply {
        send("POST", &format!("{}/api/works/import{query}", self.studio), &[("cookie", &self.cookie)], zip)
    }

    fn visit(&self, path: &str) -> Reply {
        send("GET", &format!("{}{path}", self.public), &[], &[])
    }
}

/// A busy, repeatable test picture.
fn picture(seed: u32) -> Vec<u8> {
    let mut s = seed.wrapping_mul(2654435761).max(1);
    let mut next = |n: u32| {
        s ^= s << 13;
        s ^= s >> 17;
        s ^= s << 5;
        s % n
    };
    let mut img = image::RgbImage::from_pixel(800, 600, image::Rgb([240, 236, 225]));
    for _ in 0..420 {
        let (x, y, w, h) = (next(780), next(580), 6 + next(60), 6 + next(60));
        let c = image::Rgb([next(256) as u8, next(256) as u8, next(256) as u8]);
        for py in y..(y + h).min(600) {
            for px in x..(x + w).min(800) {
                img.put_pixel(px, py, c);
            }
        }
    }
    let mut out = Cursor::new(Vec::new());
    img.write_to(&mut out, image::ImageFormat::Png).unwrap();
    out.into_inner()
}

fn pictures() -> &'static [Vec<u8>; 2] {
    static P: OnceLock<[Vec<u8>; 2]> = OnceLock::new();
    P.get_or_init(|| [picture(1), picture(2)])
}

fn work(slug: &str, image: &[u8], public: bool) -> Vec<u8> {
    let manifest = json!({
        "schema": 1, "slug": slug, "title": format!("作品 {slug}"), "collection": "book",
        "targets": [{ "id": "card", "image": "圖/card.png", "public": public }],
        "scene": { "script": "scene.js" },
    });
    package::write_zip(&BTreeMap::from([
        ("popleaf.json".to_string(), manifest.to_string().into_bytes()),
        ("圖/card.png".to_string(), image.to_vec()),
        ("scene.js".to_string(), b"export default async () => ({});\n".repeat(80)),
        ("sound.mp3".to_string(), vec![7; 5000]),
    ]))
}

/// Runs the blocking test body beside the server.
async fn with(f: impl FnOnce(&Site) + Send + 'static) {
    let site = Site::open().await;
    tokio::task::spawn_blocking(move || {
        f(&site);
        site.running.stop();
    })
    .await
    .unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_public_port_cannot_change_anything() {
    with(|s| {
        let t = s.new_token(true);
        let auth = format!("Bearer {t}");
        for (method, path) in [
            ("GET", "/api/state"),
            ("POST", "/api/login"),
            ("POST", "/api/setup"),
            ("GET", "/api/works"),
            ("POST", "/api/works/import"),
            ("POST", "/api/tokens"),
            ("PUT", "/api/tunnel"),
            ("GET", "/api/audit"),
        ] {
            let h = [("cookie", s.cookie.as_str()), ("authorization", auth.as_str())];
            // No body: it would be refused unread, and hanging up on one can reset the connection first.
            let r = send(method, &format!("{}{path}", s.public), &h, &[]);
            // Falls through to the visitor page, which only knows GET: no such route, no JSON.
            assert!(matches!(r.status, 404 | 405 | 503), "{method} {path} gave {}", r.status);
            assert!(!r.header("content-type").contains("json"), "{path}");
        }
        assert!(s.owner("GET", "/api/works", Value::Null).json().as_array().unwrap().is_empty());
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn the_studio_only_answers_this_computer() {
    with(|s| {
        let url = format!("{}/api/state", s.studio);
        let port = s.studio.rsplit(':').next().unwrap();
        assert_eq!(send("GET", &url, &[], &[]).status, 200);
        assert_eq!(send("GET", &url, &[("host", &format!("localhost:{port}"))], &[]).status, 200);
        for h in [
            ("host", "evil.example"),
            ("host", "popleaf.example.com"),
            ("cf-connecting-ip", "1.2.3.4"),
            ("cf-ray", "x"),
            ("x-forwarded-for", "127.0.0.1"),
            ("via", "1.1 proxy"),
        ] {
            assert_eq!(send("GET", &url, &[h], &[]).status, 403, "{h:?}");
        }
        // The page itself is covered too, not just the API.
        assert_eq!(send("GET", &s.studio, &[("cf-ray", "x")], &[]).status, 403);
        let cross = [("cookie", s.cookie.as_str()), ("origin", "https://evil.example")];
        assert_eq!(send("POST", &format!("{}/api/logout", s.studio), &cross, &[]).status, 403);
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn signing_in() {
    with(|s| {
        for (m, p) in [
            ("GET", "/api/works"),
            ("POST", "/api/works/import"),
            ("POST", "/api/check"),
            ("GET", "/api/tokens"),
            ("GET", "/api/audit"),
            ("PUT", "/api/tunnel"),
            ("PUT", "/api/site"),
            ("POST", "/api/reveal"),
            ("DELETE", "/api/works/ab"),
        ] {
            let r = send(m, &format!("{}{p}", s.studio), &[("content-type", "application/json")], &[]);
            assert_eq!((r.status, r.code().as_str()), (401, "login"), "{m} {p}");
        }
        // The first password can only be set once.
        assert_eq!(s.owner("POST", "/api/setup", json!({ "password": "another-Passw0rd" })).code(), "already_set");
        assert_eq!(s.owner("POST", "/api/login", json!({ "password": PASSWORD })).status, 204);
        for _ in 0..5 {
            assert_eq!(s.owner("POST", "/api/login", json!({ "password": "guess" })).code(), "wrong_password");
        }
        assert_eq!(s.owner("POST", "/api/login", json!({ "password": PASSWORD })).code(), "locked");
        assert_eq!(s.owner("POST", "/api/logout", Value::Null).status, 204);
        assert_eq!(s.owner("GET", "/api/works", Value::Null).status, 401);
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn tokens_do_what_they_were_issued_for() {
    with(|s| {
        let [a, _] = pictures();
        let draft = s.new_token(false);
        let zip = work("ab", a, true);
        assert_eq!(s.token("plf_wrong", "GET", "/api/works", &[]).code(), "bad_token");
        assert_eq!(s.token(&draft, "POST", "/api/works/import?publish=1", &zip).code(), "draft_only");
        let r = s.token(&draft, "POST", "/api/works/import?note=first", &zip);
        assert_eq!(r.status, 200, "{}", r.text());
        assert_eq!(s.token(&draft, "POST", "/api/works/ab/publish", &[]).code(), "draft_only");
        assert_eq!(s.visit("/api/scan?work=ab").status, 404);
        for (m, p) in [
            ("GET", "/api/tokens"),
            ("GET", "/api/audit"),
            ("POST", "/api/reveal"),
            ("DELETE", "/api/works/ab"),
            ("DELETE", "/api/works/ab/forever"),
        ] {
            let full = s.new_token(true);
            assert_eq!(s.token(&full, m, p, &[]).code(), "owner_only", "{m} {p}");
        }
        // The key for Claude Code lands in a file and dies with its token.
        let key = s.running.app.config.key_file();
        assert_eq!(s.owner("POST", "/api/connect", json!({ "canPublish": true })).status, 204);
        let token = std::fs::read_to_string(&key).unwrap();
        assert_eq!(s.token(&token, "POST", "/api/works/ab/publish", &[]).status, 200);
        assert_eq!(s.visit("/api/scan?work=ab").status, 200);
        let list = s.owner("GET", "/api/tokens", Value::Null).json();
        assert_eq!(list["connected"], true);
        let id = list["tokens"][0]["id"].as_i64().unwrap();
        assert_eq!(s.owner("DELETE", &format!("/api/tokens/{id}"), Value::Null).status, 204);
        assert!(!key.exists());
        assert_eq!(s.token(&token, "GET", "/api/works", &[]).code(), "bad_token");
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_work_from_upload_to_deletion() {
    with(|s| {
        let [a, b] = pictures();
        let bad = s.upload("", b"not a zip");
        assert_eq!((bad.status, bad.code().as_str()), (422, "invalid_package"));

        // Draft first: visible to the owner and through a preview link only.
        let r = s.upload("?note=%E5%88%9D%E7%89%88", &work("ab", a, false));
        assert_eq!(r.status, 200, "{}", r.text());
        assert_eq!(r.json()["version"], 1);
        assert!(s.visit("/api/scan").json()["works"].as_array().unwrap().is_empty());
        let link = s.owner("POST", "/api/works/ab/preview", Value::Null).json();
        let token = link["localUrl"].as_str().unwrap().split("preview=").nth(1).unwrap().to_string();
        assert_eq!(s.visit("/api/scan?work=ab&preview=nope").status, 404);
        let set = s.visit(&format!("/api/scan?work=ab&preview={token}")).json();
        let base = set["works"][0]["base"].as_str().unwrap().to_string();
        assert!(s.visit(&format!("{base}scene.js")).header("cache-control").contains("private"));
        // The preview carries the private picture itself; no address serves it.
        let target = &set["works"][0]["targets"][0];
        assert!(target["picture"].is_null() && target["thumb"].as_str().unwrap().starts_with("data:image/jpeg;base64,"));
        assert_eq!(s.visit(&format!("{base}~/card.jpg")).status, 404);

        // Published: everyone sees it, but not the picture kept private.
        assert_eq!(s.owner("POST", "/api/works/ab/publish", Value::Null).json()["card"]["live"], 1);
        let set = s.visit("/api/scan").json();
        let target = &set["works"][0]["targets"][0];
        assert!(target["picture"].is_null() && target["thumb"].is_null() && target["label"].is_null());
        // Nobody learns what there is to find, whichever address they open.
        for path in ["/api/scan", "/api/scan?work=ab", "/api/scan?collection=book"] {
            let set = s.visit(path).json();
            assert!(set["works"][0]["about"].is_null() && !set.to_string().contains(TITLE), "{path}: {set}");
        }
        for path in ["/", "/w/ab", "/m/ab", "/b/book"] {
            let page = s.visit(path);
            assert!(page.status == 200 && !page.text().contains(TITLE), "{path}");
            assert_eq!(page.text().contains("noindex"), path != "/", "{path}");
        }
        assert_eq!(s.visit(&format!("/api/found/{}", set["works"][0]["key"].as_str().unwrap())).json()["title"], TITLE);
        for hidden in ["%E5%9C%96/card.png", "~/card.jpg", "~/cover.jpg", "popleaf.json", "~/nope.plf", "nope"] {
            assert_eq!(s.visit(&format!("{base}{hidden}")).status, 404, "{hidden}");
        }
        let data = s.visit(target["data"].as_str().unwrap());
        assert_eq!((data.status, &data.body[..4]), (200, &b"PLF1"[..]));
        let js = send("GET", &format!("{}{base}scene.js", s.public), &[("accept-encoding", "gzip")], &[]);
        assert_eq!(js.header("content-encoding"), "gzip");
        assert!(js.header("content-type").contains("javascript") && js.header("cache-control").contains("immutable"));
        let part = send("GET", &format!("{}{base}sound.mp3", s.public), &[("range", "bytes=10-19")], &[]);
        assert_eq!((part.status, part.body.len()), (206, 10));
        assert_eq!(part.header("content-type"), "audio/mpeg");

        // A second version with the picture made public.
        let r = s.upload("?publish=1", &work("ab", a, true)).json();
        assert_eq!((r["version"].as_u64(), r["published"].as_bool()), (Some(2), Some(true)));
        assert_eq!(s.visit(&format!("{base}scene.js")).header("cache-control"), "private, max-age=3600"); // preview lives on
        assert!(!s.visit("/api/scan?collection=book").text().contains(TITLE));
        assert!(s.visit("/w/ab").text().contains(TITLE));
        let t = s.visit("/api/scan?work=ab").json()["works"][0]["targets"][0].clone();
        assert_eq!(s.visit(t["picture"].as_str().unwrap()).body, *a);
        assert_eq!(&s.visit(t["thumb"].as_str().unwrap()).body[..2], b"\xFF\xD8");

        // Texts change in place; publishing an older version rolls back.
        let edited = s.owner("PATCH", "/api/works/ab", json!({ "title": "新 <名稱>" })).json();
        assert_eq!((edited["card"]["live"].as_u64(), edited["manifest"]["title"].as_str()), (Some(3), Some("新 <名稱>")));
        assert_eq!(s.owner("PATCH", "/api/works/ab", json!({ "title": "" })).status, 422);
        assert_eq!(s.owner("PATCH", "/api/works/ab", json!({ "listed": false })).status, 200);
        assert!(s.visit("/api/scan").json()["works"].as_array().unwrap().is_empty());
        assert_eq!(s.visit("/api/scan?work=ab").json()["title"], "新 <名稱>");
        assert_eq!(s.owner("POST", "/api/works/ab/publish?version=1", Value::Null).json()["card"]["live"], 1);
        assert_eq!(s.owner("POST", "/api/works/ab/publish?version=9", Value::Null).status, 404);
        assert_eq!(s.owner("DELETE", "/api/works/ab/versions/1", Value::Null).status, 400);
        assert_eq!(s.owner("DELETE", "/api/works/ab/versions/2", Value::Null).status, 204);

        // Export gives back the same package.
        let zip = s.owner("GET", "/api/works/ab/export", Value::Null).body;
        let p = package::read_zip(&zip).ok().unwrap();
        assert_eq!((p.files["圖/card.png"].as_slice(), p.manifest.title.as_str()), (a.as_slice(), "新 <名稱>"));

        // The same picture in another work is pointed out; a new one is fine.
        let twin = s.upload("", &work("cd", a, true)).json();
        assert!(twin["report"]["warnings"].to_string().contains("同一張辨識圖"), "{twin}");
        let other = s.upload("", &work("ef", b, true)).json();
        assert!(!other["report"]["warnings"].to_string().contains("同一張辨識圖"), "{other}");

        // Counting ignores unknown events and keys.
        let key = s.visit("/api/scan?work=ab").json()["works"][0]["key"].clone();
        for (k, e) in [(key.clone(), "open"), (key.clone(), "found"), (key.clone(), "junk"), (json!("nope"), "open")] {
            let body = json!({ "key": k, "event": e }).to_string();
            let h = [("content-type", "application/json")];
            assert_eq!(send("POST", &format!("{}/api/event", s.public), &h, body.as_bytes()).status, 204);
        }
        let d = s.owner("GET", "/api/works/ab", Value::Null).json();
        assert_eq!((d["card"]["opens"].as_u64(), d["card"]["finds"].as_u64()), (Some(1), Some(1)));
        assert_eq!(d["stats"].as_array().unwrap().len(), 2);

        // Trash, restore, delete for good; files nobody uses disappear.
        assert_eq!(s.owner("DELETE", "/api/works/ab/forever", Value::Null).status, 400);
        assert_eq!(s.owner("DELETE", "/api/works/ab", Value::Null).status, 204);
        assert_eq!(s.visit("/api/scan?work=ab").status, 404);
        assert_eq!(s.upload("", &work("ab", a, true)).code(), "in_trash");
        assert_eq!(s.owner("POST", "/api/works/ab/restore", Value::Null).status, 204);
        assert_eq!(s.visit("/api/scan?work=ab").status, 404, "restoring must not publish");
        for slug in ["ab", "cd", "ef"] {
            s.owner("DELETE", &format!("/api/works/{slug}"), Value::Null);
            assert_eq!(s.owner("DELETE", &format!("/api/works/{slug}/forever"), Value::Null).status, 204);
        }
        let blobs = s.running.app.config.data.join("blobs");
        let left = std::fs::read_dir(blobs).unwrap().flatten().flat_map(|d| std::fs::read_dir(d.path()).unwrap()).count();
        assert_eq!(left, 0);
        let log = s.owner("GET", "/api/audit", Value::Null).json().to_string();
        assert!(log.contains("永久刪除") && !log.contains(PASSWORD));
    })
    .await;
}

/// A form the way the studio sends it.
fn form(parts: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = Vec::new();
    for (name, data) in parts {
        let head = format!("--x\r\nContent-Disposition: form-data; name=\"{name}\"; filename=\"f\"\r\n\r\n");
        out.extend_from_slice(head.as_bytes());
        out.extend_from_slice(data);
        out.extend_from_slice(b"\r\n");
    }
    out.extend_from_slice(b"--x--\r\n");
    out
}

#[tokio::test(flavor = "multi_thread")]
async fn importing_what_somebody_else_made() {
    with(|s| {
        let [a, b] = pictures();
        let zip = work("ab", a, false);
        let send = |path: &str, parts: &[(&str, &[u8])]| {
            let kind = ("content-type", "multipart/form-data; boundary=x");
            send("POST", &format!("{}/api{path}", s.studio), &[("cookie", &s.cookie), kind], &form(parts))
        };

        let offer = send("/inspect", &[(":package", &zip)]).json();
        assert_eq!(offer["manifest"]["slug"], "ab");
        assert!(offer["existing"].is_null() && offer["report"]["errors"].as_array().unwrap().is_empty());
        assert!(offer["pictures"]["card"].as_str().unwrap().starts_with("data:image/jpeg;base64,"));

        // Nothing is stored by looking.
        assert_eq!(s.owner("GET", "/api/works/ab", Value::Null).status, 404);
        assert_eq!(s.upload("", &zip).status, 200);
        let offer = send("/inspect", &[(":package", &zip)]).json();
        assert_eq!((&offer["existing"]["latest"], &offer["existing"]["published"]), (&json!(1), &json!(false)));

        // Under another name, for another picture, at another size.
        let changes = json!({
            "slug": "cd", "title": "改過", "collection": "",
            "targets": { "card": { "widthMm": 420.0, "public": true } },
        });
        let changes = changes.to_string().into_bytes();
        let parts = [(":package", &zip[..]), (":changes", &changes), (":picture/card", b)];
        let done = send("/works/import", &parts);
        assert_eq!(done.status, 200, "{}", done.text());
        assert_eq!((&done.json()["slug"], &done.json()["created"]), (&json!("cd"), &json!(true)));
        let made = popleaf_server::package::read_zip(&s.owner("GET", "/api/works/cd/export", Value::Null).body).ok().unwrap();
        let t = &made.manifest.targets[0];
        assert_eq!((t.width_mm, t.public, made.manifest.title.as_str()), (420.0, true, "改過"));
        assert!(made.manifest.collection.is_none() && !made.files.contains_key("圖/card.png"));
        assert_eq!(&made.files[&t.image], b);

        // A decision about a target that is not there is a mistake, not a no-op.
        let wrong = send("/works/import", &[(":package", &zip), (":picture/nope", b)]);
        assert_eq!(wrong.status, 422);
        let wrong = send("/works/import", &[(":package", &zip), (":picture/card", b"GIF89a")]);
        assert_eq!(wrong.status, 422);
        assert_eq!(s.upload("", &work("import", a, false)).status, 422);

        // Folders inside folders, as unpacking and zipping again leaves them.
        let deep = popleaf_server::package::read_zip(&zip).ok().unwrap().files;
        let deep = deep.into_iter().map(|(k, v)| (format!("外/內/{k}"), v)).collect();
        assert_eq!(s.upload("", &popleaf_server::package::write_zip(&deep)).status, 200);
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn odds_and_ends() {
    with(|s| {
        let r = s.visit("/qr.svg?path=/w/ab");
        assert!(r.text().contains("<svg") && r.header("content-type").contains("svg"));
        assert_eq!(s.visit("/qr.svg?path=//evil.example").status, 400);
        assert!(s.visit("/healthz").text().contains("popleaf"));
        assert!(s.visit("/").header("content-security-policy").contains("frame-ancestors 'self' http://127.0.0.1"));
        assert_eq!(s.owner("GET", "/api/tunnel", Value::Null).json()["state"], "notSetUp");
        assert_eq!(s.owner("PUT", "/api/tunnel", json!({ "on": true })).status, 400);
        assert_eq!(s.owner("PUT", "/api/site", json!({ "title": "書房", "tagline": "看" })).status, 204);
        assert_eq!(s.visit("/api/scan").json()["title"], "書房");
        let image = send("POST", &format!("{}/api/check-image", s.studio), &[("cookie", &s.cookie)], &pictures()[0]);
        assert!(image.json()["stars"].as_f64().unwrap() > 2.0, "{}", image.text());
        // What others need to make works is for the owner to hand out.
        for which in ["prompt", "skill", "workbench"] {
            let r = s.owner("GET", &format!("/api/kit/{which}"), Value::Null);
            assert!(r.status == 503 || r.header("content-disposition").contains("popleaf-"), "{which}");
            assert_eq!(s.visit(&format!("/api/kit/{which}")).status, 404);
        }
        // Too many events from one visitor are dropped.
        let body = json!({ "key": "x", "event": "open" }).to_string();
        let h = [("content-type", "application/json"), ("cf-connecting-ip", "9.9.9.9")];
        let last = (0..61).map(|_| send("POST", &format!("{}/api/event", s.public), &h, body.as_bytes()).status).last();
        assert_eq!(last, Some(429));
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn files_phones_keep() {
    with(|s| {
        let [a, _] = pictures();
        assert_eq!(s.upload("", &work("ab", a, false)).status, 200);
        let link = s.owner("POST", "/api/works/ab/preview", Value::Null).json();
        let token = link["localUrl"].as_str().unwrap().split("preview=").nth(1).unwrap().to_string();
        let draft = s.visit(&format!("/api/scan?work=ab&preview={token}")).json();
        assert!(draft["works"][0]["files"].as_array().unwrap().is_empty());

        s.owner("POST", "/api/works/ab/publish", Value::Null);
        let files = s.visit("/api/scan?work=ab").json()["works"][0]["files"].clone();
        let files = files.as_array().unwrap();
        let paths: Vec<_> = files.iter().map(|f| f["path"].as_str().unwrap()).collect();
        assert_eq!(paths, ["~/card.plf", "scene.js", "sound.mp3"], "no manifest and no private picture");
        let address = |f: &Value| format!("/d/{}.bin", f["hash"].as_str().unwrap());
        for f in files {
            for h in [&[][..], &[("x-ahead", "1")]] {
                let r = send("GET", &format!("{}{}", s.public, address(f)), h, &[]);
                assert_eq!((r.status, r.body.len() as u64), (200, f["size"].as_u64().unwrap()), "{f}");
                assert!(r.header("cache-control").contains("immutable"));
            }
        }
        assert_eq!(s.visit(&format!("/d/{}.bin", "0".repeat(64))).status, 404);
        assert_eq!(s.visit("/d/..%2f..%2fpopleaf.db.bin").status, 404);

        // Taken down: nobody can fetch them any more.
        s.owner("POST", "/api/works/ab/unpublish", Value::Null);
        assert_eq!(s.visit(&address(&files[2])).status, 404);
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn the_samples_that_come_along() {
    with(|s| {
        let places = || -> Vec<(String, String)> {
            let list = s.owner("GET", "/api/samples", Value::Null).json();
            let text = |v: &Value| v.as_str().unwrap().to_string();
            list.as_array().unwrap().iter().map(|w| (text(&w["slug"]), text(&w["place"]))).collect()
        };
        let pair = |a: &str, b: &str| (a.to_string(), b.to_string());
        assert!(places().is_empty());
        let at = &s.running.app.config.samples;
        for (i, slug) in ["red", "blue", "extra"].into_iter().enumerate() {
            for (name, data) in package::read_zip(&work(slug, &pictures()[i % 2], true)).unwrap().files {
                let file = at.join(slug).join(name);
                std::fs::create_dir_all(file.parent().unwrap()).unwrap();
                std::fs::write(file, data).unwrap();
            }
        }
        // Only what the list names, and only folders that are there.
        std::fs::write(at.join("samples.json"), r#"["red", "blue", "gone", "../red"]"#).unwrap();
        assert_eq!(places(), [pair("red", "missing"), pair("blue", "missing")]);
        let token = s.new_token(true);
        assert_eq!(s.token(&token, "POST", "/api/samples", b"").status, 403);

        // One press adds them all, first sample on top.
        assert_eq!(s.owner("POST", "/api/samples", Value::Null).json().as_array().unwrap().len(), 2);
        assert_eq!(places(), [pair("red", "added"), pair("blue", "added")]);
        assert_eq!((s.visit("/w/red").status, s.visit("/w/blue").status, s.visit("/w/extra").status), (200, 200, 404));
        assert_eq!(s.owner("GET", "/api/works", Value::Null).json()[0]["slug"], "red");

        // Pressing again changes nothing, and does not bring back what was thrown away.
        s.owner("DELETE", "/api/works/blue", Value::Null);
        assert_eq!(places(), [pair("red", "added"), pair("blue", "trashed")]);
        assert_eq!(s.owner("POST", "/api/samples", Value::Null).json(), serde_json::json!([]));
        assert_eq!(s.owner("GET", "/api/works/red", Value::Null).json()["versions"].as_array().unwrap().len(), 1);
    })
    .await;
}
