//! PopleafStudio.exe: starts the server, shows the studio in a window and
//! keeps serving from the tray after the window is closed.
//!
//!     PopleafStudio.exe           opens the studio, or wakes the copy that runs
//!     PopleafStudio.exe --tray    starts without opening the window
//!     PopleafStudio.exe --quit    ends the copy that runs
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::atomic::{AtomicBool, Ordering};

use popleaf_server::{logger, start, Config, Running};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

const TRAY: &str = "--tray";
const QUIT: &str = "--quit";

/// Whether the owner has been told that closing the window keeps the service up.
static TOLD: AtomicBool = AtomicBool::new(false);

type Outcome<T> = Result<T, Box<dyn std::error::Error>>;

/// Opens an address in the owner's own browser.
fn browse(url: &str) {
    let _ = std::process::Command::new("rundll32.exe").args(["url.dll,FileProtocolHandler", url]).spawn();
}

/// Brings the studio window up, making it on first use.
fn show(app: &AppHandle) -> Outcome<()> {
    if let Some(w) = app.get_webview_window("main") {
        w.show()?;
        w.unminimize()?;
        return Ok(w.set_focus()?);
    }
    let config = app.state::<Running>().app.config.clone();
    let home = config.studio_url();
    let own = home.clone();
    WebviewWindowBuilder::new(app, "main", WebviewUrl::External(home.parse()?))
        .title("Popleaf 後台")
        .inner_size(1280.0, 860.0)
        .min_inner_size(420.0, 560.0)
        .center()
        // Its profile stays with the rest of the app's data.
        .data_directory(config.data.join("window"))
        // The page takes dropped files itself.
        .disable_drag_drop_handler()
        // Everything that is not the studio belongs in a real browser.
        .on_navigation(move |url| {
            let inside = url.as_str().starts_with(&own) || !matches!(url.scheme(), "http" | "https");
            if !inside {
                browse(url.as_str());
            }
            inside
        })
        .on_new_window(|url, _| {
            browse(url.as_str());
            NewWindowResponse::Deny
        })
        .build()?;
    Ok(())
}

/// For tray and second-copy events. Making a web view inside an event handler
/// deadlocks on Windows, so it happens on another thread.
fn show_later(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = show(&app) {
            log::error!("window: {e}");
        }
    });
}

fn tray(app: &AppHandle) -> Outcome<()> {
    let item = |id: &str, text: &str| MenuItem::with_id(app, id, text, true, None::<&str>);
    let at_login = app.autolaunch().is_enabled().unwrap_or(false);
    let login = CheckMenuItem::with_id(app, "login", "登入 Windows 時自動啟動", true, at_login, None::<&str>)?;
    let line = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[&item("open", "開啟後台")?, &item("visit", "開啟掃描頁")?, &line, &login, &item("quit", "結束並停止服務")?],
    )?;
    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().ok_or("no icon")?.clone())
        .tooltip("Popleaf 服務中")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, e| match e.id().as_ref() {
            "open" => show_later(app),
            "visit" => browse(&app.state::<Running>().app.public_url()),
            "login" => {
                let auto = app.autolaunch();
                let on = auto.is_enabled().unwrap_or(false);
                if let Err(e) = if on { auto.disable() } else { auto.enable() } {
                    log::error!("autostart: {e}");
                }
                let _ = login.set_checked(auto.is_enabled().unwrap_or(false));
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|icon, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show_later(icon.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

/// Says why the server did not start, then ends the program.
fn give_up(app: &AppHandle, config: &Config, why: &str) {
    log::error!("not started: {why}");
    let text = format!(
        "Popleaf 無法啟動：{why}\n\n如果 Popleaf 已經用別的方式開著（例如 popleaf serve），先把它關掉。\n紀錄檔：{}",
        config.data.join("logs").join("popleaf.log").display()
    );
    let handle = app.clone();
    app.dialog().message(text).title("Popleaf").kind(MessageDialogKind::Error).show(move |_| handle.exit(1));
}

fn main() {
    let config = Config::at(&Config::home());
    let _ = logger::init(&config.data, cfg!(debug_assertions));
    std::panic::set_hook(Box::new(|info| log::error!("panic: {info}")));
    let told = config.data.join("window").join("told");
    TOLD.store(told.is_file(), Ordering::Relaxed);
    let asked = |what: &str| std::env::args().any(|a| a == what);
    let (quiet, quit) = (asked(TRAY), asked(QUIT));
    // Lives as long as `main`: dropping it would close both ports.
    let runtime = tokio::runtime::Runtime::new().expect("runtime");
    let tasks = runtime.handle().clone();

    let app = tauri::Builder::default()
        // First, so that a second copy only wakes this one.
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if args.iter().any(|a| a == QUIT) {
                app.exit(0);
            } else if !args.iter().any(|a| a == TRAY) {
                show_later(app);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(Default::default(), Some(vec![TRAY])))
        .setup(move |app| {
            if quit {
                // Nothing was running.
                app.handle().exit(0);
                return Ok(());
            }
            match tasks.block_on(start(config.clone())) {
                Ok(running) => {
                    app.manage(running);
                    tray(app.handle())?;
                    if !quiet {
                        show(app.handle())?;
                    }
                }
                Err(e) => give_up(app.handle(), &config, &e.to_string()),
            }
            Ok(())
        })
        .on_window_event(move |window, e| {
            if let WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                let _ = window.hide();
                if !TOLD.swap(true, Ordering::Relaxed) {
                    let _ = std::fs::write(&told, "");
                    window
                        .dialog()
                        .message("視窗關了，服務還在：手機照樣能掃。\n\n要再打開後台或停止服務，點工作列右下角的 Popleaf 圖示。")
                        .title("Popleaf")
                        .show(|_| {});
                }
            }
        })
        .build(tauri::generate_context!());
    match app {
        Ok(app) => app.run(|app, e| match e {
            // Without a window the program lives on in the tray.
            RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
            RunEvent::Exit => {
                if let Some(running) = app.try_state::<Running>() {
                    running.stop();
                }
            }
            _ => {}
        }),
        Err(e) => log::error!("app: {e}"),
    }
}
