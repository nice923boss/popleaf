//! On-line focal length estimation.
//!
//! Browsers do not reveal the lens. Perspective in a tilted view of a plane
//! pins the focal length down, so it is refined while the user moves. All key
//! views share one focal length; their poses are eliminated analytically.

use crate::math::{cholesky_solve, dot, mulv, normalize, transpose, V3};
use crate::pose::{linearize, mahalanobis2, Camera, Obs, Pose, V6};

#[derive(Clone)]
struct KeyView {
    pose: Pose,
    obs: Vec<Obs>,
    dir: V3,
    strength: f64,
}

#[derive(Clone)]
pub struct FocalEstimator {
    views: Vec<KeyView>,
    /// Prior mean in pixels.
    f0: f64,
    prior: f64,
    pub f: f64,
    /// Relative standard deviation of `f`.
    pub sigma: f64,
    since: u32,
}

const MAX_VIEWS: usize = 8;
/// Relative standard deviation of the generic starting guess.
pub const PRIOR_GENERIC: f64 = 0.12;
/// The same for a value remembered from an earlier session.
pub const PRIOR_KNOWN: f64 = 0.03;
/// Unmodelled error per measurement in pixels: lens distortion, a bent page.
const MODEL_NOISE: f64 = 0.45;

impl FocalEstimator {
    pub fn new(f0: f64, prior: f64) -> Self {
        FocalEstimator { views: Vec::new(), f0, prior, f: f0, sigma: prior, since: 0 }
    }

    pub fn views(&self) -> usize {
        self.views.len()
    }

    /// Offers a tracked frame. Returns `true` when the estimate was renewed.
    pub fn offer(&mut self, pose: &Pose, obs: &[Obs], cam: &Camera) -> bool {
        self.since += 1;
        if self.since < 6 || obs.len() < 24 {
            return false;
        }
        // Depth range over the page relative to its distance.
        let strength = pose.tilt().sin() / pose.t[2];
        if strength < 0.12 || pose.tilt() > 1.2 {
            return false;
        }
        let dir = mulv(&transpose(&pose.r), &normalize(&pose.t));
        let view = KeyView { pose: *pose, obs: obs.iter().map(soften).collect(), dir, strength };
        let near = self.views.iter().position(|v| dot(&v.dir, &dir) > 0.98);
        match near {
            Some(i) if strength > 1.15 * self.views[i].strength => self.views[i] = view,
            Some(_) => return false,
            None => {
                if self.views.len() == MAX_VIEWS {
                    let weakest = (0..MAX_VIEWS)
                        .min_by(|&a, &b| self.views[a].strength.total_cmp(&self.views[b].strength))
                        .unwrap();
                    self.views.remove(weakest);
                }
                self.views.push(view);
            }
        }
        self.since = 0;
        self.solve(cam)
    }

    fn solve(&mut self, cam: &Camera) -> bool {
        let mut lf = (self.f / self.f0).ln();
        // Key poses were estimated under the camera of their time; rescaling
        // depth keeps the apparent size and starts close to the optimum.
        let mut poses: Vec<Pose> = self.views.iter().map(|v| v.pose).collect();
        let mut curv = 0.0;
        for it in 0..9 {
            let c = Camera { f: self.f0 * lf.exp(), ..*cam };
            let ip = 1.0 / (self.prior * self.prior);
            let (mut s, mut g) = (ip, -lf * ip);
            let mut back: Vec<Option<(V6, V6)>> = Vec::with_capacity(poses.len());
            for (v, pose) in self.views.iter().zip(&poses) {
                let mut hpp = [[0.0; 6]; 6];
                let (mut hpf, mut bp) = ([0.0; 6], [0.0; 6]);
                let (mut hff, mut bf) = (0.0, 0.0);
                // Widen the robust kernel while the start is still far off.
                let cut = if it < 3 { 400.0 } else { 16.0 };
                for o in &v.obs {
                    let Some((r, [ju, jv], q)) = linearize(pose, &c, o) else { continue };
                    let e = mahalanobis2(&r, &o.info) / cut;
                    if e >= 1.0 {
                        continue;
                    }
                    let w = (1.0 - e).powi(2);
                    let (a, b, d) = (o.info[0] * w, o.info[1] * w, o.info[2] * w);
                    let jf = [c.f * q[0], c.f * q[1]];
                    let (fa, fb) = (jf[0] * a + jf[1] * b, jf[0] * b + jf[1] * d);
                    hff += fa * jf[0] + fb * jf[1];
                    bf += fa * r[0] + fb * r[1];
                    for i in 0..6 {
                        let ai = ju[i] * a + jv[i] * b;
                        let bi = ju[i] * b + jv[i] * d;
                        bp[i] += ai * r[0] + bi * r[1];
                        hpf[i] += ai * jf[0] + bi * jf[1];
                        for j in 0..=i {
                            hpp[i][j] += ai * ju[j] + bi * jv[j];
                        }
                    }
                }
                for i in 0..6 {
                    hpp[i][i] += 1e-6 * (1.0 + hpp[i][i]);
                    for j in i + 1..6 {
                        hpp[i][j] = hpp[j][i];
                    }
                }
                let (mut x, mut y) = (hpf, bp);
                let ok = cholesky_solve(&mut hpp.clone(), &mut x) && cholesky_solve(&mut hpp, &mut y);
                if !ok {
                    back.push(None);
                    continue;
                }
                s += hff - (0..6).map(|i| hpf[i] * x[i]).sum::<f64>();
                g += bf - (0..6).map(|i| hpf[i] * y[i]).sum::<f64>();
                back.push(Some((x, y)));
            }
            if !(s > 0.0) {
                return false;
            }
            let step = (g / s).clamp(-0.12, 0.12);
            lf = (lf + step).clamp(-0.6, 0.6);
            for (p, b) in poses.iter_mut().zip(&back) {
                if let Some((x, y)) = b {
                    let n = p.boxplus(&std::array::from_fn(|i| y[i] - x[i] * step));
                    if n.t[2] > 1e-2 {
                        *p = n;
                    }
                }
            }
            curv = s;
            if it > 4 && step.abs() < 1e-5 {
                break;
            }
        }
        if !lf.is_finite() {
            return false;
        }
        for (v, p) in self.views.iter_mut().zip(poses) {
            v.pose = p;
        }
        self.sigma = (1.0 / curv).sqrt();
        self.f = self.f0 * lf.exp();
        true
    }
}

/// Adds model noise to a measurement: `C' = C + s^2 I`.
fn soften(o: &Obs) -> Obs {
    let [a, b, d] = o.info;
    let det = (a * d - b * b).max(1e-12);
    let n = MODEL_NOISE * MODEL_NOISE;
    let (c0, c1, c2) = (d / det + n, -b / det, a / det + n);
    let q = c0 * c2 - c1 * c1;
    Obs { info: [c2 / q, -c1 / q, c0 / q], ..*o }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::math::{so3_exp, Rng};
    use crate::pose::refine;

    #[test]
    fn recovers_focal_from_tilted_views() {
        let truth = Camera { f: 505.0, cx: 319.5, cy: 179.5 };
        let guess = Camera { f: 600.0, ..truth };
        let mut est = FocalEstimator::new(guess.f, PRIOR_GENERIC);
        let mut rng = Rng::new(9);
        for k in 0..60 {
            let a = k as f64 * 0.05;
            let r = so3_exp(&[0.8 * a.cos(), 0.8 * a.sin(), 0.1]);
            let gt = Pose { r, t: [0.05, 0.0, 1.5] };
            let obs: Vec<Obs> = (0..48)
                .map(|_| {
                    let p = [rng.unit() - 0.5, rng.unit() - 0.5];
                    let q = gt.project(&truth, &[p[0], p[1], 0.0]).unwrap();
                    Obs { p, uv: [q[0] + rng.gauss() * 0.15, q[1] + rng.gauss() * 0.15], info: [40.0, 0.0, 40.0] }
                })
                .collect();
            let start = Pose { t: [0.05, 0.0, 1.5 * 600.0 / 505.0], ..gt };
            let p = refine(&start, &guess, &obs, None, 10, 1.0, &mut Vec::new()).unwrap().pose;
            est.offer(&p, &obs, &guess);
        }
        assert!((est.f / truth.f - 1.0).abs() < 0.012, "{} sigma {}", est.f, est.sigma);
        assert!(est.sigma < 0.02);
    }
}
