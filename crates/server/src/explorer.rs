//! Open a folder in File Explorer and bring that window to the front.
//!
//! The server has no window of its own, so Windows' foreground lock leaves a freshly opened
//! Explorer window behind the browser. We snapshot the Explorer windows, open the folder, find
//! the new (or reused) window, attach to the foreground thread to raise it, then guard for two
//! seconds in case Windows hands the foreground back to the browser.
use std::path::{Path, PathBuf};

/// Open `path` (a folder, or with `select` its parent with the file highlighted). Returns at once.
pub fn show(path: &Path, select: bool) -> std::io::Result<()> {
    imp::show(path, select)
}

/// Does an Explorer title belong to `folder`? ("<name> - 檔案總管", "<name> - File Explorer", full path)
pub fn shows(title: &str, folder: &Path) -> bool {
    let name = folder.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let full = folder.to_string_lossy().into_owned();
    [name, full].iter().filter(|n| !n.is_empty()).any(|n| title == n || title.starts_with(&format!("{n} - ")))
}

fn target_folder(path: &Path, select: bool) -> PathBuf {
    if select {
        path.parent().map(Path::to_path_buf).unwrap_or_else(|| path.to_path_buf())
    } else {
        path.to_path_buf()
    }
}

#[cfg(windows)]
mod imp {
    use std::collections::HashMap;
    use std::os::windows::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::time::{Duration, Instant};

    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, EnumWindows, GetClassNameW, GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId,
        IsIconic, IsWindowVisible, SetForegroundWindow, ShowWindow, SW_RESTORE,
    };

    const EXPLORER_CLASS: &str = "CabinetWClass";
    const WAIT: Duration = Duration::from_secs(3);
    const REUSED_AFTER: Duration = Duration::from_secs(1);
    const HOLD: Duration = Duration::from_secs(2);
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    pub fn show(path: &Path, select: bool) -> std::io::Result<()> {
        let before: Vec<isize> = windows().into_keys().collect();
        let shown = path.to_string_lossy().replace('/', "\\");
        let arg = if select { format!("/select,\"{shown}\"") } else { format!("\"{shown}\"") };
        std::process::Command::new("explorer.exe").raw_arg(arg).creation_flags(CREATE_NO_WINDOW).spawn()?;
        let folder = super::target_folder(path, select);
        std::thread::Builder::new().name("explorer-front".into()).spawn(move || bring_forward(before, folder))?;
        Ok(())
    }

    fn wide_to_string(buf: &[u16], n: i32) -> String {
        String::from_utf16_lossy(&buf[..n.max(0) as usize])
    }

    unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let found = &mut *(lparam as *mut HashMap<isize, String>);
        let mut buf = [0u16; 512];
        let n = GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if wide_to_string(&buf, n) == EXPLORER_CLASS && IsWindowVisible(hwnd) != 0 {
            let n = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
            found.insert(hwnd as isize, wide_to_string(&buf, n));
        }
        1
    }

    /// Visible Explorer windows: handle -> title.
    fn windows() -> HashMap<isize, String> {
        let mut found: HashMap<isize, String> = HashMap::new();
        unsafe {
            EnumWindows(Some(collect), &mut found as *mut HashMap<isize, String> as LPARAM);
        }
        found
    }

    fn bring_forward(before: Vec<isize>, folder: PathBuf) {
        let start = Instant::now();
        while start.elapsed() < WAIT {
            let wins = windows();
            let mut target = wins.keys().copied().find(|h| !before.contains(h));
            if target.is_none() && start.elapsed() >= REUSED_AFTER {
                target = wins.iter().find(|(_, t)| super::shows(t, &folder)).map(|(h, _)| *h);
            }
            if let Some(h) = target {
                hold_front(h, &folder);
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        log::warn!("explorer: no window showing {} within {} s", folder.display(), WAIT.as_secs());
    }

    fn hold_front(hwnd: isize, folder: &Path) {
        let previous = unsafe { GetForegroundWindow() } as isize;
        if !activate(hwnd) {
            log::warn!("explorer: could not bring {} to the front", folder.display());
            return;
        }
        let end = Instant::now() + HOLD;
        while Instant::now() < end {
            std::thread::sleep(Duration::from_millis(100));
            let now = unsafe { GetForegroundWindow() } as isize;
            if previous != hwnd && now == previous {
                log::info!("explorer: foreground went back, raising {} again", folder.display());
                activate(hwnd);
            }
        }
    }

    fn activate(hwnd: isize) -> bool {
        let h = hwnd as HWND;
        unsafe {
            if IsIconic(h) != 0 {
                ShowWindow(h, SW_RESTORE);
            }
            let fg = GetForegroundWindow();
            let fg_thread = if fg.is_null() { 0 } else { GetWindowThreadProcessId(fg, std::ptr::null_mut()) };
            let me = GetCurrentThreadId();
            let attached = fg_thread != 0 && fg_thread != me && AttachThreadInput(me, fg_thread, 1) != 0;
            BringWindowToTop(h);
            let ok = SetForegroundWindow(h) != 0;
            if attached {
                AttachThreadInput(me, fg_thread, 0);
            }
            ok
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use std::path::Path;

    pub fn show(path: &Path, select: bool) -> std::io::Result<()> {
        let folder = super::target_folder(path, select);
        let opener = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
        std::process::Command::new(opener).arg(folder).spawn().map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn title_matching() {
        let f = Path::new("D:/Popleaf/exports/小紅帽");
        assert!(shows("小紅帽", f));
        assert!(shows("小紅帽 - 檔案總管", f));
        assert!(shows("小紅帽 - File Explorer", f));
        assert!(!shows("小紅帽x", f));
        assert!(!shows("exports - 檔案總管", f));
    }
}
