//! Runs the engine on raw gray frames of any origin and prints the outcome.
//! Usage: still <target gray> <w> <h> <frames gray> <fw> <fh>

use popleaf_tracker::{Engine, Gray, State, Target};

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let n = |i: usize| a[i].parse::<usize>().unwrap();
    let t = Target::compile(&Gray::from_raw(n(2), n(3), std::fs::read(&a[1]).unwrap()));
    let asp = t.aspect() * 0.5;
    let (fw, fh) = (n(5), n(6));
    let data = std::fs::read(&a[4]).unwrap();
    let mut e = Engine::new(fw, fh, None);
    e.add_target(t);
    let mut locked = 0;
    let count = data.len() / (fw * fh);
    for (i, f) in data.chunks_exact(fw * fh).enumerate() {
        let o = e.process(f, i as f64 * 33.3).clone();
        if o.state != State::Searching {
            locked += 1;
        }
        if count < 40 || i % (count / 20).max(1) == 0 {
            let mut c = e.camera();
            c.f = o.focal;
            let corners: Vec<String> = [[-0.5, -asp], [0.5, -asp], [0.5, asp], [-0.5, asp]]
                .iter()
                .map(|p| o.pose.project(&c, &[p[0], p[1], 0.0]).map_or("-".into(), |q| format!("{:.1},{:.1}", q[0], q[1])))
                .collect();
            println!("{i} {:?} in={} q={:.2} f={:.0} kp={:?} {}", o.state, o.inliers, o.quality, o.focal, e.last_counts(), corners.join(" "));
        }
    }
    println!("locked {locked}/{count}");
}
