//! compile <gray> <w> <h> <out>
use popleaf_tracker::{Gray, Target};
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let g = Gray::from_raw(a[2].parse().unwrap(), a[3].parse().unwrap(), std::fs::read(&a[1]).unwrap());
    std::fs::write(&a[4], Target::compile(&g).to_bytes()).unwrap();
}
