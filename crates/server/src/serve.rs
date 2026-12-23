//! Wires the pieces together and opens the two ports.
use std::net::SocketAddr;
use std::sync::Arc;

use axum::http::StatusCode;
use parking_lot::{Mutex, RwLock};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;
use tokio::sync::watch;
use ts_rs::TS;

use crate::auth::Throttle;
use crate::config::Config;
use crate::db;
use crate::downloads::Line;
use crate::error::{ApiError, Result};
use crate::public::{self, Limiter};
use crate::store::Store;
use crate::studio;
use crate::tunnel::Tunnel;
use crate::works::Live;

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "public.ts")]
pub struct Site {
    pub title: String,
    pub tagline: String,
}

impl Default for Site {
    fn default() -> Self {
        Self { title: "Popleaf".into(), tagline: "打開相機對準圖片，讓故事從紙上長出來。".into() }
    }
}

pub struct App {
    pub config: Config,
    pub db: Mutex<Connection>,
    pub store: Store,
    /// Held while blobs exist that no version claims yet.
    pub blobs: Mutex<()>,
    pub tunnel: Arc<Tunnel>,
    pub throttle: Throttle,
    pub limiter: Limiter,
    pub line: Line,
    live: RwLock<Arc<Live>>,
    site: RwLock<Site>,
}

impl App {
    fn open(config: Config) -> Result<Arc<Self>> {
        std::fs::create_dir_all(&config.data)?;
        let app = Self {
            db: Mutex::new(db::open(&config.data.join("popleaf.db"))?),
            store: Store::open(config.data.join("blobs"))?,
            blobs: Mutex::default(),
            tunnel: Tunnel::new(&config),
            throttle: Throttle::default(),
            limiter: Limiter::default(),
            line: Line::default(),
            live: RwLock::default(),
            site: RwLock::default(),
            config,
        };
        app.refresh()?;
        Ok(Arc::new(app))
    }

    /// Reloads what visitors see. Call after every change to works or settings.
    pub fn refresh(&self) -> Result<()> {
        let conn = self.db.lock();
        *self.live.write() = Arc::new(Live::load(&conn)?);
        *self.site.write() = db::setting(&conn, "site")?;
        Ok(())
    }

    pub fn live(&self) -> Arc<Live> {
        self.live.read().clone()
    }

    pub fn site(&self) -> Site {
        self.site.read().clone()
    }

    /// Address visitors use: the tunnel's, or this computer's without one.
    pub fn public_url(&self) -> String {
        self.tunnel.url().unwrap_or_else(|| self.config.local_public_url())
    }
}

/// A started server. Dropping it does not stop it; call `stop`.
pub struct Running {
    pub app: Arc<App>,
    stop: watch::Sender<bool>,
}

impl Running {
    pub fn stop(&self) {
        self.app.tunnel.stop();
        let _ = self.stop.send(true);
    }
}

/// Opens both ports on loopback; port 0 picks a free one. The tunnel comes up
/// by itself unless the owner switched it off.
pub async fn start(mut config: Config) -> Result<Running> {
    let bind = |port: u16| async move {
        TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], port))).await.map_err(|e| {
            log::error!("port {port}: {e}");
            ApiError::new(StatusCode::CONFLICT, "port_taken", format!("連接埠 {port} 已經被別的程式用了"))
        })
    };
    let public_port = bind(config.public_port).await?;
    let studio_port = bind(config.studio_port).await?;
    config.public_port = public_port.local_addr()?.port();
    config.studio_port = studio_port.local_addr()?.port();

    let app = App::open(config)?;
    let (stop, stopped) = watch::channel(false);
    let sites = [(public_port, public::router(app.clone())), (studio_port, studio::router(app.clone()))];
    for (listener, router) in sites {
        let mut stopped = stopped.clone();
        let service = router.into_make_service_with_connect_info::<SocketAddr>();
        tokio::spawn(async move {
            let until = async move {
                let _ = stopped.wait_for(|s| *s).await;
            };
            if let Err(e) = axum::serve(listener, service).with_graceful_shutdown(until).await {
                log::error!("listener ended: {e}");
            }
        });
    }
    let wanted: Option<bool> = db::setting(&app.db.lock(), "tunnel")?;
    if app.tunnel.hostname.is_some() && wanted != Some(false) {
        if let Err(e) = app.tunnel.start() {
            log::warn!("tunnel not started: {e}");
        }
    }
    log::info!("Popleaf {} public {} studio {}", crate::VERSION, app.config.public_port, app.config.studio_port);
    Ok(Running { app, stop })
}
