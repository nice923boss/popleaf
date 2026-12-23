//! Wide-baseline detection: binary features, multi-probe LSH over every
//! loaded target, then guided RANSAC.

use crate::corner::{distribute, Corner, FastDetector};
use crate::homography::{self, apply, P2};
use crate::image::{from_level, Gray, Pyramid};
use crate::math::{Rng, M3};
use crate::orb::{describe, hamming, orientation, Desc, PATCH_R};
use crate::target::Target;

#[derive(Clone, Copy)]
pub struct Keypoint {
    /// Level-0 frame coordinates.
    pub x: f32,
    pub y: f32,
    pub angle: f32,
    pub log_scale: f32,
    pub desc: Desc,
}

/// Extracts oriented binary features from a frame pyramid.
#[derive(Default)]
pub struct Extractor {
    fast: FastDetector,
    corners: Vec<Corner>,
    tmp: Vec<u16>,
    blur: Gray,
    /// Self-adjusting FAST threshold per level.
    thr: [f32; 3],
}

const LEVEL_BUDGET: [usize; 3] = [520, 320, 90];

impl Extractor {
    pub fn extract(&mut self, frame: &Pyramid, out: &mut Vec<Keypoint>) {
        out.clear();
        for (l, &budget) in LEVEL_BUDGET.iter().enumerate() {
            let Some(img) = frame.levels.get(l) else { break };
            if self.thr[l] < 1.0 {
                self.thr[l] = 18.0;
            }
            self.fast.detect(img, PATCH_R + 1, self.thr[l] as u8, &mut self.corners);
            let n = self.corners.len() as f32;
            let want = budget as f32 * 2.0;
            if n < want * 0.8 {
                self.thr[l] = (self.thr[l] * 0.8).max(6.0);
            } else if n > want * 1.8 {
                self.thr[l] = (self.thr[l] * 1.2).min(60.0);
            }
            distribute(&mut self.corners, img.w, img.h, budget);
            img.blur7_into(&mut self.tmp, &mut self.blur);
            for c in &self.corners {
                let (x, y) = (c.x as usize, c.y as usize);
                let angle = orientation(img, x, y);
                out.push(Keypoint {
                    x: from_level(c.x as f32, l),
                    y: from_level(c.y as f32, l),
                    angle,
                    log_scale: l as f32,
                    desc: describe(&self.blur, x, y, angle),
                });
            }
        }
    }
}

const TABLES: usize = 8;

struct Table {
    bits: Vec<u8>,
    start: Vec<u32>,
    items: Vec<u32>,
}

#[inline]
fn key(bits: &[u8], d: &Desc) -> usize {
    let mut k = 0usize;
    for (i, &b) in bits.iter().enumerate() {
        k |= ((d[(b >> 6) as usize] >> (b & 63)) as usize & 1) << i;
    }
    k
}

/// Descriptor index shared by all targets.
#[derive(Default)]
pub struct Index {
    desc: Vec<Desc>,
    /// `(target, feature)` for each descriptor.
    owner: Vec<(u32, u32)>,
    tables: Vec<Table>,
    stamp: Vec<u32>,
    tick: u32,
}

#[derive(Clone, Copy, Debug)]
pub struct Match {
    pub target: u32,
    pub feat: u32,
    pub key: u32,
    pub dist: u32,
}

impl Index {
    pub fn build(targets: &[Target]) -> Index {
        let mut ix = Index::default();
        for (t, tg) in targets.iter().enumerate() {
            for (f, ft) in tg.feats.iter().enumerate() {
                ix.desc.push(ft.desc);
                ix.owner.push((t as u32, f as u32));
            }
        }
        let n = ix.desc.len().max(1);
        let kbits = ((n as f32).log2() - 1.5).round().clamp(6.0, 16.0) as usize;
        let mut rng = Rng::new(0x1234_5678);
        for _ in 0..TABLES {
            let mut bits: Vec<u8> = Vec::new();
            while bits.len() < kbits {
                let b = rng.below(256) as u8;
                if !bits.contains(&b) {
                    bits.push(b);
                }
            }
            let size = 1usize << kbits;
            let mut start = vec![0u32; size + 1];
            for d in &ix.desc {
                start[key(&bits, d) + 1] += 1;
            }
            for i in 0..size {
                start[i + 1] += start[i];
            }
            let mut fill = start.clone();
            let mut items = vec![0u32; ix.desc.len()];
            for (i, d) in ix.desc.iter().enumerate() {
                let k = key(&bits, d);
                items[fill[k] as usize] = i as u32;
                fill[k] += 1;
            }
            ix.tables.push(Table { bits, start, items });
        }
        ix.stamp = vec![0; ix.desc.len()];
        ix
    }

    /// Nearest neighbour with a ratio test against the best *different* spot.
    pub fn match_all(&mut self, targets: &[Target], kps: &[Keypoint], out: &mut Vec<Match>) {
        out.clear();
        if self.desc.is_empty() {
            return;
        }
        const MAX_DIST: u32 = 72;
        for (ki, k) in kps.iter().enumerate() {
            self.tick = self.tick.wrapping_add(1);
            if self.tick == 0 {
                self.stamp.fill(0);
                self.tick = 1;
            }
            let (mut d1, mut b1) = (u32::MAX, u32::MAX);
            let (mut d2, mut o2) = (u32::MAX, (0u32, 0u32));
            for t in &self.tables {
                let k0 = key(&t.bits, &k.desc);
                for p in 0..=t.bits.len() {
                    let kk = if p == 0 { k0 } else { k0 ^ (1 << (p - 1)) };
                    for &i in &t.items[t.start[kk] as usize..t.start[kk + 1] as usize] {
                        let iu = i as usize;
                        if self.stamp[iu] == self.tick {
                            continue;
                        }
                        self.stamp[iu] = self.tick;
                        let d = hamming(&self.desc[iu], &k.desc);
                        if d < d1 {
                            if b1 != u32::MAX && !same_spot(targets, self.owner[iu], self.owner[b1 as usize]) {
                                d2 = d1;
                                o2 = self.owner[b1 as usize];
                            } else if b1 != u32::MAX && d2 != u32::MAX && same_spot(targets, self.owner[iu], o2) {
                                // The runner-up is a view of the new winner.
                                d2 = u32::MAX;
                            }
                            d1 = d;
                            b1 = i;
                        } else if d < d2 && !same_spot(targets, self.owner[iu], self.owner[b1 as usize]) {
                            d2 = d;
                            o2 = self.owner[iu];
                        }
                    }
                }
            }
            if b1 != u32::MAX && d1 <= MAX_DIST && (d2 == u32::MAX || (d1 as f32) < 0.86 * d2 as f32) {
                let (target, feat) = self.owner[b1 as usize];
                out.push(Match { target, feat, key: ki as u32, dist: d1 });
            }
        }
    }
}

#[inline]
fn same_spot(targets: &[Target], a: (u32, u32), b: (u32, u32)) -> bool {
    if a.0 != b.0 {
        return false;
    }
    let (p, q) = (&targets[a.0 as usize].feats[a.1 as usize], &targets[a.0 as usize].feats[b.1 as usize]);
    (p.x - q.x).abs() < 0.025 && (p.y - q.y).abs() < 0.025
}

#[derive(Clone, Debug)]
pub struct Candidate {
    pub target: usize,
    /// Homography from plane coordinates to level-0 pixels.
    pub h: M3,
    pub inliers: Vec<(P2, P2)>,
    pub score: f64,
}

fn wrap(a: f32) -> f32 {
    let t = std::f32::consts::TAU;
    a - t * (a / t).round()
}

struct Corr {
    p: P2,
    uv: P2,
    rot: f32,
    /// log2 pixels per plane unit
    ls: f32,
    tol: f64,
}

/// Finds geometrically consistent targets, best first.
pub fn verify(
    targets: &[Target], kps: &[Keypoint], matches: &[Match], rng: &mut Rng, out: &mut Vec<Candidate>,
) {
    out.clear();
    let mut groups: Vec<Vec<&Match>> = vec![Vec::new(); targets.len()];
    for m in matches {
        groups[m.target as usize].push(m);
    }
    let mut order: Vec<usize> = (0..targets.len()).filter(|&t| groups[t].len() >= 6).collect();
    order.sort_by_key(|&t| std::cmp::Reverse(groups[t].len()));
    for &t in order.iter().take(6) {
        let g = &mut groups[t];
        g.sort_by_key(|m| m.dist);
        let tg = &targets[t];
        let c: Vec<Corr> = g
            .iter()
            .map(|m| {
                let (f, k) = (&tg.feats[m.feat as usize], &kps[m.key as usize]);
                Corr {
                    p: [f.x as f64, f.y as f64],
                    uv: [k.x as f64, k.y as f64],
                    rot: wrap(k.angle - f.angle),
                    ls: k.log_scale - f.log_scale,
                    tol: 3.0 * 2f64.powf(k.log_scale as f64 * 0.75),
                }
            })
            .collect();
        if let Some(cand) = ransac(tg, &c, rng) {
            out.push(Candidate { target: t, ..cand });
        }
    }
    out.sort_by(|a, b| b.score.total_cmp(&a.score));
}

fn ransac(tg: &Target, c: &[Corr], rng: &mut Rng) -> Option<Candidate> {
    let hh = tg.aspect() * 0.5;
    let mut best: Option<(f64, M3)> = None;
    let mut near: Vec<usize> = Vec::new();
    let mut iters = 0;
    let max_seeds = 60.min(c.len());
    let score_of = |h: &M3| -> f64 {
        let mut s = 0.0;
        for k in c {
            let q = apply(h, k.p[0], k.p[1]);
            let e = ((q[0] - k.uv[0]).powi(2) + (q[1] - k.uv[1]).powi(2)) / (k.tol * k.tol);
            if e < 1.0 {
                s += 1.0 - e;
            }
        }
        s
    };
    for seed in 0..max_seeds {
        let a = &c[seed];
        let (sn, cs) = (a.rot as f64).sin_cos();
        let k = 2f64.powf(a.ls as f64);
        near.clear();
        for (j, b) in c.iter().enumerate() {
            if j == seed || wrap(b.rot - a.rot).abs() > 0.6 || (b.ls - a.ls).abs() > 0.9 {
                continue;
            }
            let (dx, dy) = ((b.p[0] - a.p[0]) * k, (b.p[1] - a.p[1]) * k);
            let (ex, ey) = (a.uv[0] + cs * dx - sn * dy, a.uv[1] + sn * dx + cs * dy);
            let e = ((ex - b.uv[0]).powi(2) + (ey - b.uv[1]).powi(2)).sqrt();
            let d = (dx * dx + dy * dy).sqrt();
            if d > 6.0 && e < 0.6 * d + 12.0 {
                near.push(j);
            }
        }
        if near.len() < 5 {
            continue;
        }
        for _ in 0..14 {
            iters += 1;
            let mut s = [seed, 0, 0, 0];
            for q in 1..4 {
                s[q] = near[rng.below(near.len())];
            }
            if s[1] == s[2] || s[1] == s[3] || s[2] == s[3] {
                continue;
            }
            let src = s.map(|i| c[i].p);
            let dst = s.map(|i| c[i].uv);
            let Some(h) = homography::from4(&src, &dst) else { continue };
            if !homography::is_plausible(&h, 0.5, hh) {
                continue;
            }
            let sc = score_of(&h);
            if best.as_ref().map_or(true, |b| sc > b.0) {
                // Local optimisation on the inliers.
                let mut cur = (sc, h);
                for _ in 0..3 {
                    let (mut ps, mut us) = (Vec::new(), Vec::new());
                    for k in c {
                        let q = apply(&cur.1, k.p[0], k.p[1]);
                        if (q[0] - k.uv[0]).hypot(q[1] - k.uv[1]) < 1.5 * k.tol {
                            ps.push(k.p);
                            us.push(k.uv);
                        }
                    }
                    if ps.len() < 6 {
                        break;
                    }
                    let Some(h2) = homography::fit(&ps, &us, None) else { break };
                    let s2 = score_of(&h2);
                    if s2 <= cur.0 || !homography::is_plausible(&h2, 0.5, hh) {
                        break;
                    }
                    cur = (s2, h2);
                }
                best = Some(cur);
            }
        }
        if let Some(b) = &best {
            if b.0 > 25.0 || (b.0 > 12.0 && iters > 120) || iters > 420 {
                break;
            }
        }
    }
    let (score, h) = best?;
    let inliers: Vec<(P2, P2)> = c
        .iter()
        .filter(|k| {
            let q = apply(&h, k.p[0], k.p[1]);
            (q[0] - k.uv[0]).hypot(q[1] - k.uv[1]) < k.tol
        })
        .map(|k| (k.p, k.uv))
        .collect();
    // Count distinct spots: one corner seen in several levels is one vote.
    let mut spots: Vec<P2> = Vec::new();
    for (p, _) in &inliers {
        if spots.iter().all(|q| (p[0] - q[0]).hypot(p[1] - q[1]) > 0.02) {
            spots.push(*p);
        }
    }
    (spots.len() >= 6 && score >= 4.0).then_some(Candidate { target: 0, h, inliers, score })
}
