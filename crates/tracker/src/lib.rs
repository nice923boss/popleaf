//! Popleaf planar image tracking engine.
//!
//! One crate serves both sides: the server compiles and rates reference
//! images natively, the browser runs the same code as WebAssembly.

pub mod beacon;
mod beacon_art;
pub mod corner;
pub mod detect;
pub mod engine;
pub mod focal;
pub mod homography;
pub mod image;
pub mod math;
pub mod orb;
mod pattern;
pub mod pose;
pub mod rating;
pub mod smooth;
pub mod target;
pub mod track;

pub use engine::{Engine, Output, State};
pub use image::Gray;
pub use target::Target;
