//! rate <gray> <w> <h> ...
use popleaf_tracker::{rating::rate, Gray, Target};
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    for c in a.chunks_exact(3) {
        let g = Gray::from_raw(c[1].parse().unwrap(), c[2].parse().unwrap(), std::fs::read(&c[0]).unwrap());
        let t = Target::compile(&g);
        let t0 = std::time::Instant::now();
        let r = rate(&t);
        println!(
            "{:<44} stars {:.1} feats {} points {} cover {:.2} scan {:.2} hold {:.2}  {:.1}s",
            c[0], r.stars, r.features, r.points, r.coverage, r.scan_rate, r.hold, t0.elapsed().as_secs_f64()
        );
    }
}
