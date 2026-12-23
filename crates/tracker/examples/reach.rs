//! reach <gray> <w> <h>: how small the image may get on screen, and the distance that means.
use popleaf_tracker::{rating::reach, Gray, Target};
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let g = Gray::from_raw(a[1].parse().unwrap(), a[2].parse().unwrap(), std::fs::read(&a[0]).unwrap());
    let t = Target::compile(&g);
    for size in [0.6, 0.45, 0.35, 0.28, 0.22, 0.18, 0.15, 0.12, 0.10] {
        // The simulated camera has a focal length of 0.8 frame widths.
        println!("size {size:.2}  distance {:.1} x long side  lock {:.0}%", 0.8 / size, reach(&t, size) * 100.0);
    }
}
