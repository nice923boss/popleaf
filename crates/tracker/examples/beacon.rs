//! Looks for the hint sticker in raw frames and prints one line per frame:
//! score x y radius angle milliseconds, with score 0 when nothing was found.
//!
//!     beacon <frames.gray> <width> <height>

use popleaf_tracker::beacon::Finder;
use popleaf_tracker::image::Pyramid;
use std::time::Instant;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let [file, w, h] = &a[..] else { panic!("beacon <frames.gray> <width> <height>") };
    let (w, h): (usize, usize) = (w.parse().unwrap(), h.parse().unwrap());
    let data = std::fs::read(file).unwrap();
    let mut finder = Finder::new();
    let mut pyr = Pyramid::default();
    let mut out = String::new();
    for frame in data.chunks_exact(w * h) {
        pyr.build(w, h, frame, 4);
        let t = Instant::now();
        let s = finder.find(&pyr).unwrap_or_default();
        let ms = t.elapsed().as_secs_f64() * 1e3;
        out += &format!("{:.3} {:.2} {:.2} {:.2} {:.3} {ms:.3}\n", s.score, s.x, s.y, s.radius, s.angle);
    }
    print!("{out}");
}
