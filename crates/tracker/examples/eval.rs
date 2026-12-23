//! Scores the engine on ground-truth sequences.
//! Usage: eval <target gray> <w> <h> <sequence dir> [--known-focal] [--dump name]

use popleaf_tracker::math::{mul, so3_log, transpose};
use popleaf_tracker::pose::{Camera, Pose};
use popleaf_tracker::{Engine, Gray, State, Target};
use std::time::Instant;

struct Seq {
    name: String,
    w: usize,
    h: usize,
    f: f64,
    poses: Vec<Pose>,
    data: Vec<u8>,
}

fn load(dir: &str, name: &str) -> Seq {
    let txt = std::fs::read_to_string(format!("{dir}/{name}.txt")).unwrap();
    let mut it = txt.split_ascii_whitespace().map(|v| v.parse::<f64>().unwrap());
    let mut n = || it.next().unwrap();
    let (w, h, f, c) = (n() as usize, n() as usize, n(), n() as usize);
    let poses = (0..c)
        .map(|_| Pose { r: std::array::from_fn(|_| n()), t: std::array::from_fn(|_| n()) })
        .collect();
    let data = std::fs::read(format!("{dir}/{name}.gray")).unwrap();
    Seq { name: name.into(), w, h, f, poses, data }
}

fn pct(v: &mut [f64], p: f64) -> f64 {
    if v.is_empty() {
        return f64::NAN;
    }
    v.sort_by(f64::total_cmp);
    v[((v.len() - 1) as f64 * p) as usize]
}

fn run(s: &Seq, t: &Target, known: bool, dump: bool) -> String {
    let mut e = Engine::new(s.w, s.h, None);
    if known {
        e.fix_focal(s.f);
    }
    e.add_target(t.clone());
    let cam = Camera { f: s.f, cx: (s.w as f64 - 1.0) * 0.5, cy: (s.h as f64 - 1.0) * 0.5 };
    let a = t.aspect() * 0.5;
    let base = [[-0.5, -a, 0.0], [0.5, -a, 0.0], [0.5, a, 0.0], [-0.5, a, 0.0], [0.0, 0.0, 0.0]];
    let high = [[-0.3, 0.0, -0.5], [0.3, 0.0, -0.5], [0.0, 0.2, -0.6]];
    let (mut eb, mut eh, mut jb, mut jh, mut er) = (vec![], vec![], vec![], vec![], vec![]);
    let (mut ms, mut ms_search) = (vec![], vec![]);
    let (mut visible, mut tracked, mut first, mut wrong) = (0, 0, None, 0);
    let mut prev: Option<Vec<[f64; 2]>> = None;
    let mut relocks = 0;
    let mut last = 0;
    for (i, gt) in s.poses.iter().enumerate() {
        let g = &s.data[i * s.w * s.h..][..s.w * s.h];
        let was = i > 0 && last != 0;
        let t0 = Instant::now();
        let o = e.process(g, i as f64 * 33.333).clone();
        let dt = t0.elapsed().as_secs_f64() * 1e3;
        if was {
            ms.push(dt);
        } else {
            ms_search.push(dt);
        }
        last = o.state as u32;
        relocks = o.lock_id;
        // Visible when at least a third of a grid over the page is in frame.
        let mut inside = 0;
        for y in 0..5 {
            for x in 0..5 {
                let p = [(x as f64 - 2.0) * 0.22, (y as f64 - 2.0) * 0.44 * a, 0.0];
                if let Some([u, v]) = gt.project(&cam, &p) {
                    if u > 0.0 && v > 0.0 && u < s.w as f64 && v < s.h as f64 {
                        inside += 1;
                    }
                }
            }
        }
        let vis = inside >= 9;
        visible += vis as u32;
        if o.state == State::Searching {
            prev = None;
            if dump {
                println!("{i} lost vis={vis} kps={:?}", e.last_counts());
            }
            continue;
        }
        first.get_or_insert(i);
        if vis && o.state == State::Tracking {
            tracked += 1;
        }
        let cam_e = Camera { f: o.focal, ..cam };
        let err = |ps: &[[f64; 3]], est: &Pose, ce: &Camera| -> Vec<[f64; 2]> {
            ps.iter()
                .map(|p| {
                    let (a, b) = (est.project(ce, p).unwrap_or([9e9; 2]), gt.project(&cam, p).unwrap());
                    [a[0] - b[0], a[1] - b[1]]
                })
                .collect()
        };
        let rms = |v: &[[f64; 2]]| (v.iter().map(|e| e[0] * e[0] + e[1] * e[1]).sum::<f64>() / v.len() as f64).sqrt();
        let b = err(&base, &o.pose, &cam_e);
        let h = err(&high, &o.pose, &cam_e);
        let raw = e.raw_pose().map(|p| rms(&err(&base, &p, &cam_e)));
        if rms(&b) > 25.0 {
            wrong += 1;
        }
        if dump {
            let dr = so3_log(&mul(&transpose(&gt.r), &o.pose.r));
            println!(
                "{i} {:?} b={:.2} raw={:.2} h={:.2} in={} q={:.2} f={:.1} rot={:.2}deg ms={dt:.1}",
                o.state, rms(&b), raw.unwrap_or(-1.0), rms(&h), o.inliers, o.quality, o.focal,
                (dr[0] * dr[0] + dr[1] * dr[1] + dr[2] * dr[2]).sqrt().to_degrees()
            );
        }
        let all: Vec<[f64; 2]> = b.iter().chain(&h).copied().collect();
        if let Some(p) = &prev {
            let d: Vec<[f64; 2]> = all.iter().zip(p).map(|(x, y)| [x[0] - y[0], x[1] - y[1]]).collect();
            jb.push(rms(&d[..5]));
            jh.push(rms(&d[5..]));
        }
        prev = Some(all);
        eb.push(rms(&b));
        eh.push(rms(&h));
        if let Some(r) = raw {
            er.push(r);
        }
    }
    format!(
        "{:<16} {:>5.1}% {:>4} {:>3} {:>3} | {:>5.2} {:>5.2} {:>5.2} | {:>5.2} {:>5.2} | {:>5.2} {:>5.2} {:>5.2} | {:>5.1} {:>5.1} {:>5.1} | {:>5.1} | {:+.1}%",
        s.name,
        100.0 * tracked as f64 / visible.max(1) as f64,
        first.map_or(-1, |v| v as i32),
        relocks,
        wrong,
        pct(&mut er, 0.5), pct(&mut eb, 0.5), pct(&mut eb, 0.95),
        pct(&mut eh, 0.5), pct(&mut eh, 0.95),
        pct(&mut jb, 0.5), pct(&mut jh, 0.5), pct(&mut jh, 0.95),
        pct(&mut ms, 0.5), pct(&mut ms, 0.95), pct(&mut ms, 1.0),
        pct(&mut ms_search, 0.5),
        100.0 * (e.camera().f / s.f - 1.0),
    )
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let (w, h) = (a[2].parse().unwrap(), a[3].parse().unwrap());
    let g = Gray::from_raw(w, h, std::fs::read(&a[1]).unwrap());
    let t0 = Instant::now();
    let t = Target::compile(&g);
    let bytes = t.to_bytes();
    let t = Target::from_bytes(&bytes).unwrap();
    println!(
        "target {}x{} feats={} points={:?} bytes={} compile={:.0}ms",
        t.w, t.h, t.feats.len(), t.points.iter().map(Vec::len).collect::<Vec<_>>(), bytes.len(),
        t0.elapsed().as_secs_f64() * 1e3
    );
    let known = a.iter().any(|x| x == "--known-focal");
    let serial = a.iter().any(|x| x == "--serial");
    if let Some(i) = a.iter().position(|x| x == "--dump") {
        let s = load(&a[4], &a[i + 1]);
        println!("{}", run(&s, &t, known, true));
        return;
    }
    let mut names: Vec<String> = std::fs::read_dir(&a[4])
        .unwrap()
        .filter_map(|e| e.unwrap().file_name().to_str()?.strip_suffix(".gray").map(String::from))
        .collect();
    names.sort();
    println!("name             cover frst lck bad |  raw  base  p95 |  high  p95 | jitB  jitH  p95 |   ms   p95   max | search| focal");
    let lines: Vec<String> = if serial {
        names.iter().map(|n| run(&load(&a[4], n), &t, known, false)).collect()
    } else {
        std::thread::scope(|sc| {
            let hs: Vec<_> = names.iter().map(|n| sc.spawn(|| run(&load(&a[4], n), &t, known, false))).collect();
            hs.into_iter().map(|h| h.join().unwrap()).collect()
        })
    };
    lines.iter().for_each(|l| println!("{l}"));
}
