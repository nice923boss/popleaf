//! Where things live and which ports they use.
use std::path::{Path, PathBuf};

pub const PUBLIC_PORT: u16 = 28560;
pub const STUDIO_PORT: u16 = 28561;
pub const METRICS_PORT: u16 = 28562;

#[derive(Clone, Debug)]
pub struct Config {
    pub data: PathBuf,
    /// Folder with `popleaf.yml` and the tunnel credentials.
    pub tunnel: PathBuf,
    /// Works that come with the app: a folder each, and `samples.json` with
    /// the names of those to offer. May be missing.
    pub samples: PathBuf,
    pub public_port: u16,
    pub studio_port: u16,
    pub metrics_port: u16,
}

impl Config {
    pub fn at(root: &Path) -> Self {
        Self {
            data: root.join("data"),
            tunnel: root.join("tunnel"),
            samples: root.join("works"),
            public_port: PUBLIC_PORT,
            studio_port: STUDIO_PORT,
            metrics_port: METRICS_PORT,
        }
    }

    /// `POPLEAF_HOME`, or the folder that holds the app: the nearest parent of
    /// the executable with a `popleaf.home` marker, else the exe's own folder.
    pub fn home() -> PathBuf {
        if let Some(p) = std::env::var_os("POPLEAF_HOME") {
            return p.into();
        }
        let exe = std::env::current_exe().unwrap_or_default();
        let dir = exe.parent().unwrap_or(Path::new(".")).to_path_buf();
        dir.ancestors().find(|p| p.join("popleaf.home").is_file()).map(Path::to_path_buf).unwrap_or(dir)
    }

    pub fn studio_url(&self) -> String {
        format!("http://127.0.0.1:{}/", self.studio_port)
    }

    pub fn local_public_url(&self) -> String {
        format!("http://127.0.0.1:{}", self.public_port)
    }

    /// Key file the CLI reads, written when the owner connects Claude Code.
    pub fn key_file(&self) -> PathBuf {
        self.data.join("claude-code.key")
    }
}
