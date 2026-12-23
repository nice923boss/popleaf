//! Who may change things: the owner (password session) and local tools (tokens).
//!
//! These checks sit on top of the listener split: the studio port only accepts
//! loopback connections and refuses anything that came through a proxy.
use std::sync::Arc;

use axum::extract::{FromRequestParts, Request, State};
use axum::http::request::Parts;
use axum::http::{header, HeaderMap, Method, StatusCode};
use axum::middleware::Next;
use axum::response::Response;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine as _;
use parking_lot::Mutex;
use rand::RngCore;
use rusqlite::{Connection, OptionalExtension};

use crate::db;
use crate::error::{ApiError, Result};
use crate::serve::App;
use crate::store::sha256;

pub const COOKIE: &str = "popleaf_studio";
const SESSION_DAYS: i64 = 30;
const LOG_N: u8 = 15;
const LOCK_AFTER: u32 = 5;
const LOCK_SECONDS: i64 = 60;

pub fn random_token() -> String {
    let mut b = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut b);
    URL_SAFE_NO_PAD.encode(b)
}

fn derive(password: &str, salt: &[u8], log_n: u8) -> Vec<u8> {
    let mut out = vec![0u8; 32];
    // Both calls only fail on parameters outside scrypt's limits.
    if let Ok(p) = scrypt::Params::new(log_n, 8, 1, 32) {
        let _ = scrypt::scrypt(password.as_bytes(), salt, &p, &mut out);
    }
    out
}

fn hash_password(password: &str) -> String {
    let mut salt = [0u8; 16];
    rand::rngs::OsRng.fill_bytes(&mut salt);
    format!("scrypt${LOG_N}${}${}", STANDARD.encode(salt), STANDARD.encode(derive(password, &salt, LOG_N)))
}

fn verify_password(password: &str, stored: &str) -> bool {
    let parts: Vec<&str> = stored.split('$').collect();
    let ["scrypt", n, salt, want] = parts[..] else { return false };
    let (Ok(n), Ok(salt), Ok(want)) = (n.parse(), STANDARD.decode(salt), STANDARD.decode(want)) else { return false };
    let got = derive(password, &salt, n);
    got.len() == want.len() && got.iter().zip(&want).fold(0, |d, (a, b)| d | (a ^ b)) == 0
}

fn check_strength(password: &str) -> Result<()> {
    let n = password.chars().count();
    if !(10..=128).contains(&n) {
        return Err(ApiError::bad("密碼要 10 到 128 個字元"));
    }
    let distinct: std::collections::HashSet<char> = password.chars().collect();
    if distinct.len() < 5 {
        return Err(ApiError::bad("密碼太容易猜到，請用更多不同的字元"));
    }
    Ok(())
}

pub fn has_owner(conn: &Connection) -> Result<bool> {
    Ok(conn.query_row("SELECT COUNT(*) FROM admin", [], |r| r.get::<_, i64>(0))? > 0)
}

fn save_password(conn: &Connection, password: &str) -> Result<()> {
    check_strength(password)?;
    conn.execute("INSERT OR REPLACE INTO admin VALUES (1, ?1, ?2)", (hash_password(password), db::now()))?;
    Ok(())
}

pub fn set_first_password(conn: &Connection, password: &str) -> Result<()> {
    if has_owner(conn)? {
        return Err(ApiError::new(StatusCode::CONFLICT, "already_set", "已經設定過管理密碼"));
    }
    save_password(conn, password)?;
    db::audit(conn, "管理者", "設定管理密碼", "", "")
}

/// Forgets the password and every session. Needs file access to the database,
/// so it is only reachable from a program run on this computer.
pub fn forget_password(conn: &Connection) -> Result<()> {
    conn.execute_batch("DELETE FROM admin; DELETE FROM sessions;")?;
    db::audit(conn, "本機程式", "清除管理密碼", "", "")
}

#[derive(Default)]
pub struct Throttle(Mutex<(u32, i64)>);

impl Throttle {
    fn check(&self) -> Result<()> {
        let (n, last) = *self.0.lock();
        let wait = last + LOCK_SECONDS - db::now();
        if n >= LOCK_AFTER && wait > 0 {
            let msg = format!("嘗試次數過多，請 {wait} 秒後再試");
            return Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, "locked", msg));
        }
        Ok(())
    }

    fn record(&self, ok: bool) {
        let mut s = self.0.lock();
        *s = if ok { (0, 0) } else { (s.0 + 1, db::now()) };
    }
}

pub fn check_password(app: &App, password: &str) -> Result<()> {
    app.throttle.check()?;
    let stored: Option<String> =
        app.db.lock().query_row("SELECT password FROM admin", [], |r| r.get(0)).optional()?;
    let ok = stored.is_some_and(|s| verify_password(password, &s));
    app.throttle.record(ok);
    if !ok {
        return Err(ApiError::new(StatusCode::UNAUTHORIZED, "wrong_password", "密碼不正確"));
    }
    Ok(())
}

/// Replaces the password and signs out every other window.
pub fn change_password(app: &App, old: &str, new: &str) -> Result<()> {
    check_password(app, old)?;
    let conn = app.db.lock();
    save_password(&conn, new)?;
    conn.execute("DELETE FROM sessions", [])?;
    db::audit(&conn, "管理者", "變更管理密碼", "", "")
}

/// Starts a session and returns the Set-Cookie value.
pub fn open_session(conn: &Connection) -> Result<String> {
    let token = random_token();
    let now = db::now();
    conn.execute("DELETE FROM sessions WHERE expires_at < ?1", [now])?;
    conn.execute("INSERT INTO sessions VALUES (?1, ?2, ?3)", (sha256(token.as_bytes()), now, now + SESSION_DAYS * 86400))?;
    Ok(format!("{COOKIE}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={}", SESSION_DAYS * 86400))
}

pub fn close_session(conn: &Connection, headers: &HeaderMap) -> Result<String> {
    if let Some(t) = session_token(headers) {
        conn.execute("DELETE FROM sessions WHERE hash = ?1", [sha256(t.as_bytes())])?;
    }
    Ok(format!("{COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"))
}

fn session_token(headers: &HeaderMap) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .find_map(|c| c.trim().strip_prefix(COOKIE)?.strip_prefix('='))
}

/// Creates a token and returns it. Only its hash is kept.
pub fn issue_token(conn: &Connection, name: &str, can_publish: bool) -> Result<String> {
    let token = format!("plf_{}", random_token());
    let hint = format!("{}…{}", &token[..8], &token[token.len() - 4..]);
    conn.execute(
        "INSERT INTO tokens (name, hash, hint, can_publish, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        (name, sha256(token.as_bytes()), hint, can_publish, db::now()),
    )?;
    Ok(token)
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Actor {
    Owner,
    Tool { id: i64, name: String, can_publish: bool },
}

impl Actor {
    pub fn name(&self) -> &str {
        match self {
            Actor::Owner => "管理者",
            Actor::Tool { name, .. } => name,
        }
    }

    pub fn may_publish(&self) -> Result<()> {
        match self {
            Actor::Tool { can_publish: false, .. } => {
                let m = "這把金鑰只能上傳草稿，請管理者在後台發布，或改發有發布權限的金鑰";
                Err(ApiError::new(StatusCode::FORBIDDEN, "draft_only", m))
            }
            _ => Ok(()),
        }
    }
}

fn identify(app: &App, headers: &HeaderMap) -> Result<Actor> {
    let conn = app.db.lock();
    let bearer = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer "));
    if let Some(t) = bearer {
        let hash = sha256(t.trim().as_bytes());
        let found = conn
            .query_row("SELECT id, name, can_publish FROM tokens WHERE hash = ?1", [&hash], |r| {
                Ok(Actor::Tool { id: r.get(0)?, name: r.get(1)?, can_publish: r.get(2)? })
            })
            .optional()?;
        conn.execute("UPDATE tokens SET used_at = ?2 WHERE hash = ?1", (&hash, db::now()))?;
        return found.ok_or_else(|| ApiError::new(StatusCode::UNAUTHORIZED, "bad_token", "金鑰無效或已撤銷"));
    }
    let live = match session_token(headers) {
        Some(t) => conn
            .query_row(
                "SELECT 1 FROM sessions WHERE hash = ?1 AND expires_at > ?2",
                (sha256(t.as_bytes()), db::now()),
                |_| Ok(()),
            )
            .optional()?
            .is_some(),
        None => false,
    };
    live.then_some(Actor::Owner).ok_or_else(|| ApiError::new(StatusCode::UNAUTHORIZED, "login", "請先登入"))
}

impl FromRequestParts<Arc<App>> for Actor {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self> {
        identify(app, &parts.headers)
    }
}

/// Proof that the request comes from the signed-in owner, not from a token.
pub struct Owner;

impl FromRequestParts<Arc<App>> for Owner {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self> {
        match identify(app, &parts.headers)? {
            Actor::Owner => Ok(Owner),
            _ => Err(ApiError::new(StatusCode::FORBIDDEN, "owner_only", "這個動作只有登入的管理者能做")),
        }
    }
}

/// Lets a request into the studio only when it was made on this computer, by
/// the studio page itself or a local tool.
pub async fn local_only(State(app): State<Arc<App>>, req: Request, next: Next) -> Result<Response> {
    let deny = |m: &str| Err(ApiError::new(StatusCode::FORBIDDEN, "local_only", m));
    let h = req.headers();
    // cloudflared and other proxies always add at least one of these.
    let proxied = h.keys().any(|k| {
        let k = k.as_str();
        k.starts_with("cf-") || k.starts_with("x-forwarded-") || matches!(k, "forwarded" | "x-real-ip" | "via")
    });
    if proxied {
        return deny("管理後台只能在這台電腦上使用");
    }
    // A DNS-rebinding page would reach loopback under its own host name.
    let port = app.config.studio_port;
    let ours = [format!("127.0.0.1:{port}"), format!("localhost:{port}")];
    let host = h.get(header::HOST).and_then(|v| v.to_str().ok()).unwrap_or("");
    if !ours.iter().any(|o| o == host) {
        return deny("不接受這個主機名稱");
    }
    if !matches!(*req.method(), Method::GET | Method::HEAD) {
        let origin = h.get(header::ORIGIN).and_then(|v| v.to_str().ok());
        if origin.is_some_and(|o| !ours.iter().any(|x| o.strip_prefix("http://") == Some(x))) {
            return deny("不接受其他網站送來的請求");
        }
    }
    Ok(next.run(req).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_round_trip() {
        let h = hash_password("correct horse");
        assert!(verify_password("correct horse", &h));
        assert!(!verify_password("correct horsf", &h));
        assert!(!verify_password("", "scrypt$15$$"));
        assert!(check_strength("aaaaaaaaaaaa").is_err());
    }
}
