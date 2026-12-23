//! Content-addressed file store. A blob never changes once written, so
//! versions share identical files and browsers may cache them.
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use flate2::write::GzEncoder;
use flate2::Compression;
use sha2::{Digest, Sha256};

#[derive(Clone)]
pub struct Store {
    root: PathBuf,
}

pub fn sha256(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

/// Formats that shrink noticeably over HTTP.
pub fn compressible(path: &str) -> bool {
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    matches!(ext.as_str(), "js" | "mjs" | "json" | "glb" | "gltf" | "bin" | "svg" | "txt" | "vtt" | "plf" | "wav" | "ttf")
}

pub fn gzip(data: &[u8]) -> Vec<u8> {
    let mut e = GzEncoder::new(Vec::new(), Compression::new(8));
    // Writing into a Vec cannot fail.
    let _ = e.write_all(data);
    e.finish().unwrap_or_default()
}

impl Store {
    pub fn open(root: PathBuf) -> std::io::Result<Self> {
        fs::create_dir_all(&root)?;
        Ok(Self { root })
    }

    pub fn path(&self, hash: &str) -> PathBuf {
        self.root.join(&hash[..2]).join(hash)
    }

    /// The gzip copy, when one was worth keeping.
    pub fn gz_path(&self, hash: &str) -> PathBuf {
        self.root.join(&hash[..2]).join(format!("{hash}.gz"))
    }

    pub fn put(&self, data: &[u8], compress: bool) -> std::io::Result<String> {
        let hash = sha256(data);
        let path = self.path(&hash);
        if !path.exists() {
            write_atomic(&path, data)?;
        }
        let gz = self.gz_path(&hash);
        if compress && !gz.exists() {
            let packed = gzip(data);
            if packed.len() < data.len() * 9 / 10 {
                write_atomic(&gz, &packed)?;
            }
        }
        Ok(hash)
    }

    pub fn read(&self, hash: &str) -> std::io::Result<Vec<u8>> {
        fs::read(self.path(hash))
    }

    /// Deletes every blob `keep` does not claim. Returns (files, bytes) removed.
    pub fn sweep(&self, keep: impl Fn(&str) -> bool) -> std::io::Result<(usize, u64)> {
        let (mut n, mut bytes) = (0, 0);
        for dir in fs::read_dir(&self.root)?.flatten().filter(|d| d.path().is_dir()) {
            for f in fs::read_dir(dir.path())?.flatten() {
                let name = f.file_name().to_string_lossy().into_owned();
                let hash = name.split('.').next().unwrap_or("");
                if hash.len() == 64 && !keep(hash) {
                    bytes += f.metadata().map(|m| m.len()).unwrap_or(0);
                    fs::remove_file(f.path())?;
                    n += 1;
                }
            }
        }
        Ok((n, bytes))
    }
}

pub fn write_atomic(path: &Path, data: &[u8]) -> std::io::Result<()> {
    if let Some(p) = path.parent() {
        fs::create_dir_all(p)?;
    }
    let tmp = path.with_extension(format!("tmp{}", rand::random::<u32>()));
    fs::write(&tmp, data)?;
    fs::rename(&tmp, path).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}
