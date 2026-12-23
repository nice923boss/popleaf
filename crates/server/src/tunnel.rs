//! Runs this app's own named Cloudflare Tunnel.
//!
//! The tunnel has its own id, credentials and config file (`tunnel/popleaf.yml`)
//! and points at the public port only. This module starts one cloudflared and
//! stops that one process; other tunnels on the machine are never looked at.
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

use parking_lot::Mutex;
use serde::Serialize;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use ts_rs::TS;

use crate::config::Config;
use crate::winjob;

const RETRY: [u64; 5] = [2, 5, 10, 30, 60];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub enum TunnelState {
    /// No config file or no cloudflared on this computer.
    NotSetUp,
    Off,
    Connecting,
    Online,
}

#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "api.ts")]
pub struct TunnelStatus {
    pub state: TunnelState,
    pub url: Option<String>,
    /// Links to Cloudflare's edge, normally four.
    pub connections: u32,
    /// What went wrong last, for people.
    pub problem: Option<String>,
}

#[derive(Default)]
struct Inner {
    wanted: bool,
    child: Option<Child>,
    /// Changes with every start and stop, so an old watcher knows it is done.
    generation: u64,
    problem: Option<String>,
}

pub struct Tunnel {
    inner: Mutex<Inner>,
    config_file: PathBuf,
    metrics_port: u16,
    pub hostname: Option<String>,
}

const WINGET: &str =
    "Microsoft/WinGet/Packages/Cloudflare.cloudflared_Microsoft.Winget.Source_8wekyb3d8bbwe";

/// Finds cloudflared on PATH or where winget and the installer put it.
fn cloudflared() -> Option<PathBuf> {
    let var = |k: &str| std::env::var_os(k).map(PathBuf::from);
    let on_path = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect::<Vec<_>>()).unwrap_or_default();
    let known = [
        var("LOCALAPPDATA").map(|p| p.join("Microsoft/WinGet/Links")),
        var("LOCALAPPDATA").map(|p| p.join(WINGET)),
        var("ProgramFiles").map(|p| p.join("cloudflared")),
        var("ProgramFiles(x86)").map(|p| p.join("cloudflared")),
    ];
    on_path.into_iter().chain(known.into_iter().flatten()).map(|d| d.join("cloudflared.exe")).find(|p| p.is_file())
}

fn hostname(config: &Path) -> Option<String> {
    let text = std::fs::read_to_string(config).ok()?;
    text.lines().find_map(|l| l.trim().trim_start_matches("- ").strip_prefix("hostname:")).map(|h| h.trim().to_string())
}

/// The message part of a cloudflared log line, if it reports an error.
fn error_text(line: &str) -> Option<String> {
    let rest = line.split_once(" ERR ")?.1;
    Some(rest.split(" connIndex=").next().unwrap_or(rest).chars().take(300).collect())
}

/// Runs one cloudflared command and gives its output, or the reason it failed.
fn ask(exe: &Path, config_file: &Path, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new(exe);
    // Naming our own config keeps `~/.cloudflared/config.yml` out of it.
    cmd.args(["tunnel", "--config"]).arg(config_file).args(args).stdin(Stdio::null());
    let out = cmd.output().map_err(|e| format!("無法執行 cloudflared：{e}"))?;
    let text = [out.stdout, out.stderr].map(|b| String::from_utf8_lossy(&b).into_owned()).concat();
    if out.status.success() {
        return Ok(text);
    }
    let why = text.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("沒有說明原因");
    Err(why.trim().to_string())
}

fn valid_hostname(name: &str) -> bool {
    let part = |p: &str| {
        (1..=63).contains(&p.len())
            && p.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
            && !p.starts_with('-')
            && !p.ends_with('-')
    };
    name.len() <= 253 && name.split('.').count() >= 2 && name.split('.').all(part)
}

/// Creates this app's own tunnel the first time, then points `hostname` at it.
/// A DNS record that already exists is left alone unless `replace` is set.
pub fn set_up(c: &Config, hostname: &str, replace: bool) -> Result<(), String> {
    if !valid_hostname(hostname) {
        return Err(format!("「{hostname}」不是網域名稱，例：popleaf.example.com"));
    }
    let exe = cloudflared().ok_or("這台電腦沒有安裝 cloudflared。安裝：winget install Cloudflare.cloudflared")?;
    let home = std::env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_default();
    if !home.join(".cloudflared/cert.pem").is_file() {
        return Err("還沒登入 Cloudflare。先執行 cloudflared tunnel login，在瀏覽器選好網域再回來".into());
    }
    std::fs::create_dir_all(&c.tunnel).map_err(|e| format!("無法建立 {}：{e}", c.tunnel.display()))?;
    let keys = std::path::absolute(c.tunnel.join("popleaf_tunnel.json")).map_err(|e| e.to_string())?;
    let config_file = c.tunnel.join("popleaf.yml");
    if !keys.is_file() {
        let draft = c.tunnel.join("setup.yml");
        std::fs::write(&draft, "# used once, while the tunnel is created\n").map_err(|e| e.to_string())?;
        let made = ask(&exe, &draft, &["create", "--credentials-file", &keys.to_string_lossy(), "popleaf"]);
        let _ = std::fs::remove_file(&draft);
        made.map_err(|e| format!("無法建立通道：{e}"))?;
    }
    let text = std::fs::read_to_string(&keys).map_err(|e| format!("無法讀取通道憑證：{e}"))?;
    let id = serde_json::from_str::<serde_json::Value>(&text)
        .ok()
        .and_then(|v| v["TunnelID"].as_str().map(str::to_string))
        .ok_or("通道憑證的內容不對")?;
    let yml = format!(
        "# Popleaf's own tunnel. Only the public port is reachable; the studio port is never listed here.\n\
         tunnel: {id}\ncredentials-file: {}\ningress:\n  - hostname: {hostname}\n    service: http://127.0.0.1:{}\n  - service: http_status:404\n",
        keys.display(),
        c.public_port
    );
    std::fs::write(&config_file, yml).map_err(|e| format!("無法寫入 {}：{e}", config_file.display()))?;
    let mut route = vec!["route", "dns"];
    if replace {
        route.push("--overwrite-dns");
    }
    ask(&exe, &config_file, &[&route[..], &[&id, hostname]].concat()).map(drop).map_err(|e| {
        format!("通道建好了，但網域沒有指過來：{e}\n如果這個網域已經有別的 DNS 紀錄，確定要換掉時再加 --replace")
    })
}

impl Tunnel {
    pub fn new(c: &Config) -> Arc<Self> {
        let config_file = c.tunnel.join("popleaf.yml");
        Arc::new(Self {
            hostname: hostname(&config_file),
            inner: Mutex::default(),
            metrics_port: c.metrics_port,
            config_file,
        })
    }

    pub fn url(&self) -> Option<String> {
        self.hostname.as_ref().map(|h| format!("https://{h}"))
    }

    pub fn start(self: &Arc<Self>) -> Result<(), String> {
        if self.hostname.is_none() {
            return Err("還沒有通道設定檔 tunnel/popleaf.yml".into());
        }
        let exe = cloudflared().ok_or("這台電腦沒有安裝 cloudflared")?;
        let generation = {
            let mut s = self.inner.lock();
            if s.wanted {
                return Ok(());
            }
            *s = Inner { wanted: true, generation: s.generation + 1, ..Default::default() };
            s.generation
        };
        let me = self.clone();
        std::thread::spawn(move || me.supervise(exe, generation));
        Ok(())
    }

    pub fn stop(&self) {
        let child = {
            let mut s = self.inner.lock();
            let child = s.child.take();
            *s = Inner { generation: s.generation + 1, ..Default::default() };
            child
        };
        if let Some(mut c) = child {
            let _ = c.kill();
            let _ = c.wait();
            log::info!("tunnel stopped");
        }
    }

    /// Keeps cloudflared running until `stop`, waiting longer after each crash.
    fn supervise(&self, exe: PathBuf, generation: u64) {
        let mut tries = 0;
        loop {
            let began = std::time::Instant::now();
            match self.spawn(&exe) {
                Ok(mut child) => {
                    let err = child.stderr.take();
                    {
                        let mut s = self.inner.lock();
                        if s.generation != generation {
                            let _ = child.kill();
                            return;
                        }
                        s.child = Some(child);
                    }
                    log::info!("tunnel started");
                    // Ends when the process does.
                    for line in err.into_iter().flat_map(|e| BufReader::new(e).lines()).map_while(Result::ok) {
                        if let Some(e) = error_text(&line) {
                            log::warn!("cloudflared: {e}");
                            self.note(generation, e);
                        }
                    }
                }
                Err(e) => self.note(generation, format!("無法啟動 cloudflared：{e}")),
            }
            if self.inner.lock().generation != generation {
                return;
            }
            if began.elapsed() > Duration::from_secs(120) {
                tries = 0;
            }
            let wait = RETRY[tries.min(RETRY.len() - 1)];
            tries += 1;
            log::warn!("cloudflared ended, retrying in {wait} s");
            std::thread::sleep(Duration::from_secs(wait));
            if self.inner.lock().generation != generation {
                return;
            }
        }
    }

    fn note(&self, generation: u64, problem: String) {
        let mut s = self.inner.lock();
        if s.generation == generation {
            s.problem = Some(problem);
        }
    }

    fn spawn(&self, exe: &Path) -> std::io::Result<Child> {
        let mut cmd = Command::new(exe);
        cmd.args(["tunnel", "--no-autoupdate", "--metrics", &format!("127.0.0.1:{}", self.metrics_port), "--config"])
            .arg(&self.config_file)
            .arg("run")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut cmd, 0x0800_0000); // CREATE_NO_WINDOW
        let child = cmd.spawn()?;
        winjob::bind(&child);
        Ok(child)
    }

    pub async fn status(&self) -> TunnelStatus {
        let (wanted, problem) = {
            let s = self.inner.lock();
            (s.wanted, s.problem.clone())
        };
        let connections = if wanted { ready_connections(self.metrics_port).await.unwrap_or(0) } else { 0 };
        let (state, problem) = match (wanted, connections) {
            (true, 0) => (TunnelState::Connecting, problem),
            (true, _) => (TunnelState::Online, None),
            (false, _) if self.hostname.is_none() => {
                (TunnelState::NotSetUp, Some("還沒有通道設定檔 tunnel/popleaf.yml".to_string()))
            }
            (false, _) if cloudflared().is_none() => {
                (TunnelState::NotSetUp, Some("這台電腦沒有安裝 cloudflared".to_string()))
            }
            (false, _) => (TunnelState::Off, problem),
        };
        TunnelStatus { state, url: self.url(), connections, problem }
    }
}

/// Asks cloudflared's own readiness page how many links are up.
async fn ready_connections(port: u16) -> Option<u32> {
    let ask = async {
        let mut s = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.ok()?;
        s.write_all(b"GET /ready HTTP/1.0\r\nHost: localhost\r\n\r\n").await.ok()?;
        let mut text = String::new();
        s.read_to_string(&mut text).await.ok()?;
        let body = text.split("\r\n\r\n").nth(1)?;
        let v: serde_json::Value = serde_json::from_str(body.trim()).ok()?;
        v["readyConnections"].as_u64().map(|n| n as u32)
    };
    tokio::time::timeout(Duration::from_millis(800), ask).await.ok().flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_errors_from_log_lines() {
        let l = "2026-12-23T01:02:03Z ERR Failed to dial a quic connection error=\"timeout\" connIndex=0 ip=1.2.3.4";
        assert_eq!(error_text(l).as_deref(), Some("Failed to dial a quic connection error=\"timeout\""));
        assert_eq!(error_text("2026-12-23T01:02:03Z INF Registered tunnel connection"), None);
    }

    #[test]
    fn hostnames() {
        assert!(valid_hostname("popleaf.example.com"));
        for bad in ["popleaf", "https://a.b", "a..b", "-a.com", "a b.com", "A.com", "a.com/x"] {
            assert!(!valid_hostname(bad), "{bad}");
        }
    }
}
