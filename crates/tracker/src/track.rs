//! Drift-free model tracking: every frame is registered against the original
//! reference image, never against a previous camera frame.

use crate::image::{to_level, Gray, Pyramid};
use crate::pose::{refine, Camera, M6, Obs, Pose, Refined};
use crate::target::{Target, TEMPLATE_LEVELS};

const MAX_HALF: usize = 6;
const MAX_SIDE: usize = 2 * MAX_HALF + 1;
const MAX_AREA: usize = MAX_SIDE * MAX_SIDE;
const BORDERED: usize = (MAX_SIDE + 2) * (MAX_SIDE + 2);

struct Pass {
    /// Frame pyramid level.
    level: usize,
    max_points: usize,
    /// Integer ZNCC search radius; 0 skips the search.
    search: i32,
    half: usize,
    iters: usize,
    min_ncc: f32,
    max_shift: f32,
}

#[derive(Clone, Debug)]
pub struct Tracked {
    /// Maximum likelihood pose of this frame alone.
    pub pose: Pose,
    pub info: M6,
    pub inliers: usize,
    pub tried: usize,
    pub rms: f64,
    pub ncc: f32,
    /// Fraction of a 4x4 grid over the visible page that holds inliers.
    pub coverage: f32,
    /// Correspondences kept for focal length calibration.
    pub sample: Vec<Obs>,
}

#[derive(Default)]
pub struct PatchTracker {
    obs: Vec<Obs>,
    ids: Vec<(u8, u16)>,
    nccs: Vec<f32>,
    weights: Vec<f64>,
    cand: Vec<(u8, u16)>,
    /// Consecutive misses per template level and point.
    misses: Vec<Vec<u8>>,
    tick: u32,
}

struct Patch {
    n: usize,
    /// Zero-mean template and its zero-mean gradients.
    t: [f32; MAX_AREA],
    gx: [f32; MAX_AREA],
    gy: [f32; MAX_AREA],
    tt: f32,
    h: [f32; 3],
}

impl PatchTracker {
    pub fn reset(&mut self, target: &Target) {
        self.misses = target.points.iter().map(|p| vec![0; p.len()]).collect();
    }

    /// Registers the frame. `wide` enlarges the search for (re)acquisition.
    pub fn track(
        &mut self, frame: &Pyramid, target: &Target, cam: &Camera, pred: &Pose, wide: bool,
    ) -> Option<Tracked> {
        self.tick = self.tick.wrapping_add(1);
        if self.misses.len() != target.points.len() {
            self.reset(target);
        }
        if wide {
            self.misses.iter_mut().for_each(|m| m.fill(0));
        }
        let h = pred.homography(cam);
        let long = target.aspect().max(1.0);
        let apparent = cam.f / pred.t[2] * long * pred.tilt().cos().max(0.2).sqrt();
        let top = ((apparent / 52.0).log2().floor().max(0.0) as usize).min(frame.levels.len() - 1).min(3);
        if !h.iter().all(|v| v.is_finite()) {
            return None;
        }
        let mut pose = *pred;
        // Coarse levels only steer; a failure there falls through to the next.
        for level in (1..=top).rev() {
            let first = level == top;
            let search = match (first, wide) {
                (true, true) => 9,
                (true, false) => 5,
                (false, true) => 4,
                (false, false) => 2,
            };
            let pass = Pass {
                level,
                max_points: if level == 1 { 90 } else { 56 },
                search,
                half: 4,
                iters: 6,
                min_ncc: 0.62,
                max_shift: search as f32 + 1.5,
            };
            self.obs.clear();
            self.ids.clear();
            self.nccs.clear();
            self.run_pass(frame, target, cam, &pose, &pass);
            if self.obs.len() >= 6 {
                if let Some(r) = refine(&pose, cam, &self.obs, None, 8, 0.25, &mut self.weights) {
                    let need = (self.obs.len() / 3).max(6);
                    if r.inliers >= need {
                        pose = r.pose;
                    }
                }
            }
        }
        // Precision pass at full tracking resolution, plus half resolution
        // measurements that carry the solution when the frame is blurred.
        self.obs.clear();
        self.ids.clear();
        self.nccs.clear();
        let mut tried = 0;
        let fine = Pass {
            level: 0,
            max_points: 190,
            search: if top == 0 { if wide { 9 } else { 4 } } else { 0 },
            half: 5,
            iters: 8,
            min_ncc: 0.72,
            max_shift: if top == 0 { 9.0 } else { 3.0 },
        };
        tried += self.run_pass(frame, target, cam, &pose, &fine);
        let fine_ok = self.obs.len();
        if fine_ok < 90 && top >= 1 {
            let mid = Pass {
                level: 1,
                max_points: 90,
                search: 0,
                half: 5,
                iters: 8,
                min_ncc: 0.7,
                max_shift: 2.5,
            };
            tried = tried.max(self.run_pass(frame, target, cam, &pose, &mid));
        }
        if self.obs.len() < 8 {
            return None;
        }
        let r: Refined = refine(&pose, cam, &self.obs, None, 10, 0.5, &mut self.weights)?;
        if r.inliers < 8 {
            return None;
        }
        self.summarise(target, r, tried)
    }

    fn summarise(&mut self, target: &Target, r: Refined, tried: usize) -> Option<Tracked> {
        let mut grid = 0u16;
        let (mut nsum, mut n) = (0.0, 0);
        let mut sample = Vec::new();
        let hh = target.aspect();
        for (k, o) in self.obs.iter().enumerate() {
            let (l, i) = self.ids[k];
            if self.weights[k] <= 0.0 {
                let m = &mut self.misses[l as usize][i as usize];
                *m = m.saturating_add(1);
                continue;
            }
            let gx = (((o.p[0] + 0.5) * 4.0) as usize).min(3);
            let gy = (((o.p[1] / hh + 0.5) * 4.0) as usize).min(3);
            grid |= 1 << (gy * 4 + gx);
            nsum += self.nccs[k];
            n += 1;
            if n % 3 == 0 && sample.len() < 48 {
                sample.push(*o);
            }
        }
        Some(Tracked {
            pose: r.pose,
            info: r.info,
            inliers: r.inliers,
            tried: tried.max(self.obs.len()),
            rms: r.rms,
            ncc: nsum / n.max(1) as f32,
            coverage: grid.count_ones() as f32 / 16.0,
            sample,
        })
    }

    /// Measures up to `max_points` patches and appends observations.
    /// Returns how many patches were attempted.
    fn run_pass(
        &mut self, frame: &Pyramid, tg: &Target, cam: &Camera, pose: &Pose, p: &Pass,
    ) -> usize {
        let img = &frame.levels[p.level];
        let h = pose.homography(cam);
        let fs = 1.0 / (1u32 << p.level) as f64;
        let margin = p.half as f32 + 2.0;
        self.collect_candidates(tg, &h, fs, img, margin, p.max_points);
        let mut tried = 0;
        let mut patch = Patch {
            n: 2 * p.half + 1,
            t: [0.0; MAX_AREA],
            gx: [0.0; MAX_AREA],
            gy: [0.0; MAX_AREA],
            tt: 0.0,
            h: [0.0; 3],
        };
        for c in 0..self.cand.len() {
            let (l, i) = self.cand[c];
            let (li, ii) = (l as usize, i as usize);
            let q = tg.points[li][ii];
            let pl = tg.plane_of(q[0] as f32, q[1] as f32, li);
            let (u, v, j) = project_jacobian(&h, pl);
            let cx = to_level(u as f32, p.level);
            let cy = to_level(v as f32, p.level);
            // Template pixels per frame pixel.
            let k = (tg.w >> li) as f64;
            let unit = fs / k;
            let (a, b, d, e) = (j[0] * unit, j[1] * unit, j[2] * unit, j[3] * unit);
            let det = a * e - b * d;
            if det.abs() < 1e-9 {
                continue;
            }
            let m = [(e / det) as f32, (-b / det) as f32, (-d / det) as f32, (a / det) as f32];
            tried += 1;
            let ok = build_patch(&tg.pyr.levels[li], q, &m, p.half, &mut patch);
            let hit = if ok { locate(img, &patch, cx, cy, p) } else { None };
            let miss = &mut self.misses[li][ii];
            let Some((x, y, ncc, info)) = hit else {
                *miss = miss.saturating_add(1);
                continue;
            };
            *miss = 0;
            let s = (1u32 << p.level) as f64;
            let is = 1.0 / (s * s);
            self.obs.push(Obs {
                p: pl,
                uv: [(x as f64 + 0.5) * s - 0.5, (y as f64 + 0.5) * s - 0.5],
                info: [info[0] * is, info[1] * is, info[2] * is],
            });
            self.ids.push((l, i));
            self.nccs.push(ncc);
        }
        tried
    }

    /// Visible points whose template level matches the apparent scale.
    fn collect_candidates(
        &mut self, tg: &Target, h: &[f64; 9], fs: f64, img: &Gray, margin: f32, max: usize,
    ) {
        self.cand.clear();
        let longest = tg.points.iter().map(Vec::len).max().unwrap_or(0);
        // Walk all levels in lockstep so that each contributes evenly.
        let mut acc = [0usize; TEMPLATE_LEVELS];
        let steps = 48usize;
        for s in 0..steps {
            for l in 0..tg.points.len() {
                let pts = &tg.points[l];
                let end = (pts.len() * (s + 1)).div_ceil(steps).min(pts.len());
                for i in acc[l]..end {
                    let miss = self.misses[l][i];
                    if miss >= 3 && (self.tick as usize + i) % 6 != 0 {
                        continue;
                    }
                    let q = pts[i];
                    let pl = tg.plane_of(q[0] as f32, q[1] as f32, l);
                    let w = h[6] * pl[0] + h[7] * pl[1] + h[8];
                    if w < 1e-6 {
                        continue;
                    }
                    let (u, v, j) = project_jacobian(h, pl);
                    let x = (u as f32 + 0.5) * fs as f32 - 0.5;
                    let y = (v as f32 + 0.5) * fs as f32 - 0.5;
                    if !img.contains(x, y, margin) {
                        continue;
                    }
                    let scale = (j[0] * j[3] - j[1] * j[2]).abs().sqrt() * fs / (tg.w >> l) as f64;
                    let lo = if l + 1 == tg.points.len() { 0.4 } else { 0.72 };
                    let hi = if l == 0 { 5.0 } else { 1.46 };
                    if scale >= lo && scale < hi {
                        self.cand.push((l as u8, i as u16));
                    }
                }
                acc[l] = end;
            }
            if self.cand.len() >= max {
                break;
            }
        }
        debug_assert!(longest < 65536);
        self.cand.truncate(max);
    }
}

/// Projects a plane point; also returns d(u,v)/d(plane).
#[inline]
fn project_jacobian(h: &[f64; 9], p: [f64; 2]) -> (f64, f64, [f64; 4]) {
    let w = 1.0 / (h[6] * p[0] + h[7] * p[1] + h[8]);
    let u = (h[0] * p[0] + h[1] * p[1] + h[2]) * w;
    let v = (h[3] * p[0] + h[4] * p[1] + h[5]) * w;
    (u, v, [(h[0] - u * h[6]) * w, (h[1] - u * h[7]) * w, (h[3] - v * h[6]) * w, (h[4] - v * h[7]) * w])
}

/// Warps the reference patch into frame geometry and precomputes gradients.
fn build_patch(tpl: &Gray, c: [u16; 2], m: &[f32; 4], half: usize, o: &mut Patch) -> bool {
    let n = 2 * half + 1;
    let nb = n + 2;
    let r = half as f32 + 1.0;
    let (cx, cy) = (c[0] as f32, c[1] as f32);
    let ex = (m[0].abs() + m[1].abs()) * r;
    let ey = (m[2].abs() + m[3].abs()) * r;
    if cx - ex < 0.0 || cy - ey < 0.0 || cx + ex > (tpl.w - 1) as f32 || cy + ey > (tpl.h - 1) as f32 {
        // Patches may overhang the page by a little; reject large overhangs.
        if cx - ex < -1.5 || cy - ey < -1.5 || cx + ex > tpl.w as f32 + 0.5 || cy + ey > tpl.h as f32 + 0.5 {
            return false;
        }
    }
    let mut b = [0.0f32; BORDERED];
    for y in 0..nb {
        let fy = y as f32 - r;
        for x in 0..nb {
            let fx = x as f32 - r;
            b[y * nb + x] = tpl.sample(cx + m[0] * fx + m[1] * fy, cy + m[2] * fx + m[3] * fy);
        }
    }
    let area = (n * n) as f32;
    let (mut st, mut sx, mut sy) = (0.0, 0.0, 0.0);
    for y in 0..n {
        for x in 0..n {
            let i = (y + 1) * nb + x + 1;
            let k = y * n + x;
            o.t[k] = b[i];
            o.gx[k] = 0.5 * (b[i + 1] - b[i - 1]);
            o.gy[k] = 0.5 * (b[i + nb] - b[i - nb]);
            st += o.t[k];
            sx += o.gx[k];
            sy += o.gy[k];
        }
    }
    let (mt, mx, my) = (st / area, sx / area, sy / area);
    let (mut tt, mut a, mut c2, mut d) = (0.0, 0.0, 0.0, 0.0);
    for k in 0..n * n {
        o.t[k] -= mt;
        o.gx[k] -= mx;
        o.gy[k] -= my;
        tt += o.t[k] * o.t[k];
        a += o.gx[k] * o.gx[k];
        c2 += o.gx[k] * o.gy[k];
        d += o.gy[k] * o.gy[k];
    }
    o.n = n;
    o.tt = tt;
    o.h = [a, c2, d];
    // Flat patches carry no signal.
    tt > area * 9.0 && a + d > area * 1.5
}

/// Finds the patch near `(cx, cy)`: integer ZNCC search, then sub-pixel
/// alignment with gain and offset compensation.
fn locate(img: &Gray, p: &Patch, cx: f32, cy: f32, cfg: &Pass) -> Option<(f32, f32, f32, [f64; 3])> {
    let n = p.n;
    let half = (n / 2) as i32;
    let area = n * n;
    let (mut x, mut y) = (cx, cy);
    if cfg.search > 0 {
        let (bx, by) = (cx.round() as i32, cy.round() as i32);
        let mut best = (cfg.min_ncc * 0.8, 0, 0);
        let mut second = 0.0f32;
        let r = cfg.search;
        for dy in -r..=r {
            for dx in -r..=r {
                if dx * dx + dy * dy > r * r + 1 {
                    continue;
                }
                let (px, py) = (bx + dx - half, by + dy - half);
                if px < 0 || py < 0 || px as usize + n > img.w || py as usize + n > img.h {
                    continue;
                }
                let (mut si, mut sii, mut sti) = (0i32, 0i32, 0.0f32);
                for row in 0..n {
                    let o = (py as usize + row) * img.w + px as usize;
                    let s = &img.data[o..o + n];
                    let t = &p.t[row * n..row * n + n];
                    for (&v, &tv) in s.iter().zip(t) {
                        let v = v as i32;
                        si += v;
                        sii += v * v;
                        sti += v as f32 * tv;
                    }
                }
                let var = sii as f32 - (si * si) as f32 / area as f32;
                if var < area as f32 * 4.0 {
                    continue;
                }
                let ncc = sti / (var * p.tt).sqrt();
                if ncc > best.0 {
                    if (dx - best.1).abs() > 2 || (dy - best.2).abs() > 2 {
                        second = best.0;
                    }
                    best = (ncc, dx, dy);
                } else if ncc > second && ((dx - best.1).abs() > 2 || (dy - best.2).abs() > 2) {
                    second = ncc;
                }
            }
        }
        if best.0 <= cfg.min_ncc * 0.8 || (r > 4 && second > 0.96 * best.0) {
            return None;
        }
        x = (bx + best.1) as f32;
        y = (by + best.2) as f32;
    }
    // Inverse compositional alignment. Damping stops slides along edges.
    let damp = 0.01 * (p.h[0] + p.h[2]);
    let (a, b, d) = (p.h[0] + damp, p.h[1], p.h[2] + damp);
    let det = a * d - b * b;
    if det <= 1e-6 {
        return None;
    }
    let (ia, ib, id) = (d / det, -b / det, a / det);
    let mut buf = [0.0f32; MAX_AREA];
    let mut ncc = 0.0;
    let mut sr2 = 0.0;
    let hf = half as f32;
    for it in 0..cfg.iters {
        let (x0, y0) = (x - hf, y - hf);
        if x0 < 0.0 || y0 < 0.0 || x0 + n as f32 >= img.w as f32 || y0 + n as f32 >= img.h as f32 {
            return None;
        }
        let (xi, yi) = (x0 as usize, y0 as usize);
        let (fx, fy) = (x0 - xi as f32, y0 - yi as f32);
        let (w00, w10, w01, w11) =
            ((1.0 - fx) * (1.0 - fy), fx * (1.0 - fy), (1.0 - fx) * fy, fx * fy);
        let mut sum = 0.0;
        for row in 0..n {
            let o = (yi + row) * img.w + xi;
            let r0 = &img.data[o..o + n + 1];
            let r1 = &img.data[o + img.w..o + img.w + n + 1];
            let out = &mut buf[row * n..row * n + n];
            for c in 0..n {
                let v = r0[c] as f32 * w00 + r0[c + 1] as f32 * w10 + r1[c] as f32 * w01 + r1[c + 1] as f32 * w11;
                out[c] = v;
                sum += v;
            }
        }
        let mean = sum / area as f32;
        let (mut ti, mut ii) = (0.0f32, 0.0f32);
        for (v, t) in buf[..area].iter_mut().zip(&p.t[..area]) {
            *v -= mean;
            ti += *v * t;
            ii += *v * *v;
        }
        let gain = ti / p.tt;
        if gain < 0.08 {
            return None;
        }
        ncc = ti / (ii * p.tt).sqrt();
        let ig = 1.0 / gain;
        let (mut bx, mut by) = (0.0f32, 0.0f32);
        for k in 0..area {
            let e = buf[k] * ig - p.t[k];
            bx += p.gx[k] * e;
            by += p.gy[k] * e;
        }
        // Residual energy in template units.
        sr2 = (ii * ig * ig - p.tt).max(0.0) / area as f32;
        let sx = -(ia * bx + ib * by);
        let sy = -(ib * bx + id * by);
        x += sx;
        y += sy;
        if (x - cx).abs() > cfg.max_shift || (y - cy).abs() > cfg.max_shift {
            return None;
        }
        if it > 0 && sx * sx + sy * sy < 1e-4 {
            break;
        }
    }
    if ncc < cfg.min_ncc {
        return None;
    }
    // Position covariance: photometric noise through the inverse Hessian,
    // plus a floor for effects the noise model does not know about.
    let s2 = (sr2 + 2.0) as f64;
    let floor = 0.05f64 * 0.05;
    let (c0, c1, c2) = (s2 * ia as f64 + floor, s2 * ib as f64, s2 * id as f64 + floor);
    let dc = c0 * c2 - c1 * c1;
    if !(dc > 0.0) {
        return None;
    }
    Some((x, y, ncc, [c2 / dc, -c1 / dc, c0 / dc]))
}
