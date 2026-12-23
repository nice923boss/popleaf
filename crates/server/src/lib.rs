//! Popleaf server library.
//!
//! Two listeners that share a database but not a router: the public one serves
//! published works and is the only one a tunnel may reach; the studio one
//! binds to loopback and holds every route that can change something.
pub use popleaf_package as package;
pub mod auth;
pub mod config;
pub mod db;
pub mod downloads;
pub mod error;
pub mod explorer;
pub mod logger;
pub mod public;
pub mod serve;
pub mod store;
pub mod studio;
pub mod tunnel;
pub mod web;
pub mod winjob;
pub mod works;

pub use config::Config;
pub use serve::{start, App, Running};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
