//! SQLite: one file, one connection behind a lock. Queries here are short;
//! anything slow (compiling targets, writing blobs) happens outside the lock.
use std::path::Path;

use rusqlite::{Connection, OptionalExtension};
use serde::de::DeserializeOwned;
use serde::Serialize;

use crate::error::Result;

const SCHEMA: &str = "
CREATE TABLE admin (id INTEGER PRIMARY KEY CHECK (id = 1), password TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE sessions (hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE tokens (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, hint TEXT NOT NULL,
    can_publish INTEGER NOT NULL, created_at INTEGER NOT NULL, used_at INTEGER);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE collections (
    slug TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE TABLE works (
    id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, live INTEGER, listed INTEGER NOT NULL DEFAULT 1,
    trashed_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE versions (
    id INTEGER PRIMARY KEY, work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    number INTEGER NOT NULL, key TEXT NOT NULL UNIQUE, data TEXT NOT NULL, note TEXT NOT NULL,
    author TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE (work_id, number));
CREATE TABLE previews (
    hash TEXT PRIMARY KEY, version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL);
CREATE TABLE stats (
    work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE, day TEXT NOT NULL, event TEXT NOT NULL,
    count INTEGER NOT NULL, PRIMARY KEY (work_id, day, event)) WITHOUT ROWID;
CREATE TABLE audit (
    id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
    subject TEXT NOT NULL, detail TEXT NOT NULL);
";

pub fn open(path: &Path) -> Result<Connection> {
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    conn.pragma_update(None, "foreign_keys", true)?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if version == 0 {
        conn.execute_batch(&format!("BEGIN; {SCHEMA} PRAGMA user_version = 1; COMMIT;"))?;
    }
    Ok(conn)
}

pub fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

/// A settings entry, or its default when unset.
pub fn setting<T: DeserializeOwned + Default>(conn: &Connection, key: &str) -> Result<T> {
    let raw: Option<String> =
        conn.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0)).optional()?;
    Ok(raw.map(|s| serde_json::from_str(&s)).transpose()?.unwrap_or_default())
}

pub fn save_setting<T: Serialize>(conn: &Connection, key: &str, value: &T) -> Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        (key, serde_json::to_string(value)?),
    )?;
    Ok(())
}

pub fn audit(conn: &Connection, actor: &str, action: &str, subject: &str, detail: &str) -> Result<()> {
    log::info!("{actor}: {action} {subject} {detail}");
    conn.execute(
        "INSERT INTO audit (at, actor, action, subject, detail) VALUES (?1, ?2, ?3, ?4, ?5)",
        (now(), actor, action, subject, detail),
    )?;
    Ok(())
}
