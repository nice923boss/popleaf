//! Many targets at once, plus frames that show none of them.
//! multi <dir>: reads t<k>_<w>x<h>.gray targets, pos.gray + pos.txt (target id
//! per 6-frame clip) and neg.gray, all frames 640x360.
use popleaf_tracker::{Engine, Gray, State, Target};
use std::time::Instant;

const FRAME: usize = 640 * 360;
const THREADS: usize = 6;

fn main() {
    let dir = std::env::args().nth(1).unwrap();
    let mut files: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().map(|f| f.path()).collect();
    files.sort();
    let targets: Vec<Target> = std::thread::scope(|s| {
        let jobs: Vec<_> = files
            .iter()
            .filter_map(|f| {
                let n = f.file_stem()?.to_string_lossy().to_string();
                let (_, d) = n.strip_prefix('t')?.split_once('_')?;
                let (w, h) = d.split_once('x')?;
                let g = Gray::from_raw(w.parse().ok()?, h.parse().ok()?, std::fs::read(f).ok()?);
                Some(s.spawn(move || Target::compile(&g)))
            })
            .collect();
        jobs.into_iter().map(|j| j.join().unwrap()).collect()
    });
    let ids: Vec<usize> = std::fs::read_to_string(format!("{dir}/pos.txt"))
        .unwrap()
        .split_whitespace()
        .map(|v| v.parse().unwrap())
        .collect();
    let load = |n: &str| std::fs::read(format!("{dir}/{n}.gray")).unwrap();
    let (pos, neg) = (load("pos"), load("neg"));
    let clips: Vec<(Option<usize>, &[u8])> = pos
        .chunks_exact(FRAME * 6)
        .zip(&ids)
        .map(|(c, i)| (Some(*i), c))
        .chain(neg.chunks_exact(FRAME * 6).map(|c| (None, c)))
        .collect();
    let results: Vec<(Option<usize>, Option<usize>, f64)> = std::thread::scope(|s| {
        let jobs: Vec<_> = (0..THREADS)
            .map(|k| {
                let (clips, targets) = (&clips, &targets);
                s.spawn(move || {
                    let mut e = Engine::new(640, 360, None);
                    for t in targets {
                        e.add_target(t.clone());
                    }
                    let mut out = vec![];
                    for (want, clip) in clips.iter().skip(k).step_by(THREADS) {
                        e.reset();
                        let (mut seen, mut ms) = (None, 0.0);
                        for (i, f) in clip.chunks_exact(FRAME).enumerate() {
                            let t0 = Instant::now();
                            let o = e.process(f, i as f64 * 33.0);
                            if i == 1 {
                                ms = t0.elapsed().as_secs_f64() * 1e3;
                            }
                            if o.state == State::Tracking {
                                seen = Some(o.target);
                            }
                        }
                        out.push((*want, seen, ms));
                    }
                    out
                })
            })
            .collect();
        jobs.into_iter().flat_map(|j| j.join().unwrap()).collect()
    });
    let count = |f: &dyn Fn(&(Option<usize>, Option<usize>, f64)) -> bool| results.iter().filter(|r| f(r)).count();
    println!("{} targets, {} clips with one, {} without", targets.len(), ids.len(), neg.len() / FRAME / 6);
    println!("target  right missed wrong");
    for t in 0..targets.len() {
        println!(
            "{t:>4} {:>7} {:>6} {:>5}",
            count(&|r| r.0 == Some(t) && r.1 == Some(t)),
            count(&|r| r.0 == Some(t) && r.1.is_none()),
            count(&|r| r.0 == Some(t) && r.1.is_some_and(|v| v != t)),
        );
    }
    println!("false locks on negative clips: {}", count(&|r| r.0.is_none() && r.1.is_some()));
    let mut ms: Vec<f64> = results.iter().filter(|r| r.0.is_none()).map(|r| r.2).collect();
    ms.sort_by(f64::total_cmp);
    println!("search frame median {:.1} ms, p95 {:.1}", ms[ms.len() / 2], ms[ms.len() * 95 / 100]);
}
