//! Log to `data/logs/popleaf.log`, keeping one previous file.
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::Path;

use parking_lot::Mutex;

const LIMIT: u64 = 4 * 1024 * 1024;

struct FileLogger {
    file: Mutex<File>,
    echo: bool,
}

impl log::Log for FileLogger {
    fn enabled(&self, m: &log::Metadata) -> bool {
        m.level() <= log::Level::Info && (m.target().starts_with("popleaf") || m.level() <= log::Level::Warn)
    }

    fn log(&self, r: &log::Record) {
        if !self.enabled(r.metadata()) {
            return;
        }
        let line = format!("{} {:<5} {}\n", chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f"), r.level(), r.args());
        let _ = self.file.lock().write_all(line.as_bytes());
        if self.echo {
            eprint!("{line}");
        }
    }

    fn flush(&self) {}
}

pub fn init(data: &Path, echo: bool) -> std::io::Result<()> {
    let dir = data.join("logs");
    fs::create_dir_all(&dir)?;
    let path = dir.join("popleaf.log");
    if fs::metadata(&path).is_ok_and(|m| m.len() > LIMIT) {
        let _ = fs::rename(&path, dir.join("popleaf.log.1"));
    }
    let file = OpenOptions::new().create(true).append(true).open(path)?;
    if log::set_boxed_logger(Box::new(FileLogger { file: Mutex::new(file), echo })).is_ok() {
        log::set_max_level(log::LevelFilter::Info);
    }
    std::panic::set_hook(Box::new(|info| log::error!("panic: {info}")));
    Ok(())
}
