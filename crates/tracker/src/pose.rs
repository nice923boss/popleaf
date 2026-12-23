//! 6DoF pose of a plane seen by a pinhole camera.
//!
//! Plane frame: origin at the image centre, x right, y down, z into the page,
//! one unit equals the reference image width. Camera frame: x right, y down,
//! z forward. A fronto-parallel view therefore has an identity rotation.

use crate::homography::{apply, P2};
use crate::math::*;

#[derive(Clone, Copy, Debug)]
pub struct Camera {
    pub f: f64,
    pub cx: f64,
    pub cy: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pose {
    pub r: M3,
    pub t: V3,
}

pub type M6 = [[f64; 6]; 6];
pub type V6 = [f64; 6];

/// One plane-to-image measurement with its 2x2 information matrix.
#[derive(Clone, Copy, Debug)]
pub struct Obs {
    /// Plane coordinates (width = 1).
    pub p: P2,
    /// Measured pixel.
    pub uv: P2,
    /// Information `[a, b, c]` for `[[a, b], [b, c]]`, in 1/px^2.
    pub info: [f64; 3],
}

impl Pose {
    pub const IDENTITY: Pose = Pose { r: I3, t: [0.0, 0.0, 1.0] };

    #[inline]
    pub fn transform(&self, p: &V3) -> V3 {
        let q = mulv(&self.r, p);
        [q[0] + self.t[0], q[1] + self.t[1], q[2] + self.t[2]]
    }

    #[inline]
    pub fn project(&self, cam: &Camera, p: &V3) -> Option<P2> {
        let q = self.transform(p);
        (q[2] > 1e-4).then(|| [cam.f * q[0] / q[2] + cam.cx, cam.f * q[1] / q[2] + cam.cy])
    }

    /// Homography from plane coordinates to pixels.
    pub fn homography(&self, cam: &Camera) -> M3 {
        let (r, t, f) = (&self.r, &self.t, cam.f);
        [
            f * r[0] + cam.cx * r[6],
            f * r[1] + cam.cx * r[7],
            f * t[0] + cam.cx * t[2],
            f * r[3] + cam.cy * r[6],
            f * r[4] + cam.cy * r[7],
            f * t[1] + cam.cy * t[2],
            r[6],
            r[7],
            t[2],
        ]
    }

    /// Applies a tangent increment: rotation about the plane origin first,
    /// then translation of that origin, both expressed in the camera frame.
    /// This keeps rotation and position errors decoupled.
    pub fn boxplus(&self, d: &V6) -> Pose {
        Pose {
            r: orthonormalize(&mul(&so3_exp(&[d[0], d[1], d[2]]), &self.r)),
            t: [self.t[0] + d[3], self.t[1] + d[4], self.t[2] + d[5]],
        }
    }

    /// Tangent increment that moves `o` onto `self`.
    pub fn boxminus(&self, o: &Pose) -> V6 {
        let w = so3_log(&mul(&self.r, &transpose(&o.r)));
        [w[0], w[1], w[2], self.t[0] - o.t[0], self.t[1] - o.t[1], self.t[2] - o.t[2]]
    }

    /// Angle between the view direction and the page normal, in radians.
    pub fn tilt(&self) -> f64 {
        let n = [self.r[2], self.r[5], self.r[8]];
        (dot(&n, &normalize(&self.t))).clamp(-1.0, 1.0).acos()
    }

    /// Decomposes a homography from plane coordinates to pixels.
    pub fn from_homography(h: &M3, cam: &Camera) -> Option<Pose> {
        let k = 1.0 / cam.f;
        let col = |c: usize| -> V3 {
            [(h[c] - cam.cx * h[6 + c]) * k, (h[3 + c] - cam.cy * h[6 + c]) * k, h[6 + c]]
        };
        let (a, b, t) = (col(0), col(1), col(2));
        let s = (norm(&a) * norm(&b)).sqrt();
        if !(s > 1e-12) {
            return None;
        }
        let s = if t[2] < 0.0 { -1.0 / s } else { 1.0 / s };
        let sc = |v: &V3| [v[0] * s, v[1] * s, v[2] * s];
        let (a, b, t) = (sc(&a), sc(&b), sc(&t));
        // Symmetric orthonormalisation of the two in-plane axes.
        let (na, nb) = (normalize(&a), normalize(&b));
        let m = normalize(&[na[0] + nb[0], na[1] + nb[1], na[2] + nb[2]]);
        let d = normalize(&[na[0] - nb[0], na[1] - nb[1], na[2] - nb[2]]);
        let q = std::f64::consts::FRAC_1_SQRT_2;
        let x = [(m[0] + d[0]) * q, (m[1] + d[1]) * q, (m[2] + d[2]) * q];
        let y = [(m[0] - d[0]) * q, (m[1] - d[1]) * q, (m[2] - d[2]) * q];
        let z = cross(&x, &y);
        let r = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
        (r.iter().all(|v| v.is_finite()) && t[2] > 1e-4).then_some(Pose { r, t })
    }
}

/// Residual and Jacobian of one observation. Returns `None` behind the camera.
#[inline]
pub fn linearize(pose: &Pose, cam: &Camera, o: &Obs) -> Option<(P2, [V6; 2], V3)> {
    let rp = mulv(&pose.r, &[o.p[0], o.p[1], 0.0]);
    let q = [rp[0] + pose.t[0], rp[1] + pose.t[1], rp[2] + pose.t[2]];
    if q[2] < 1e-4 {
        return None;
    }
    let iz = 1.0 / q[2];
    let (x, y) = (q[0] * iz, q[1] * iz);
    let r = [o.uv[0] - (cam.f * x + cam.cx), o.uv[1] - (cam.f * y + cam.cy)];
    let fz = cam.f * iz;
    // d(u)/d(q) = fz * [1, 0, -x]; d(q)/d(omega) = -[rp]x
    let ju = [
        fz * (-x * rp[1]),
        fz * (rp[2] + x * rp[0]),
        fz * -rp[1],
        fz,
        0.0,
        -fz * x,
    ];
    let jv = [
        fz * (-rp[2] - y * rp[1]),
        fz * (y * rp[0]),
        fz * rp[0],
        0.0,
        fz,
        -fz * y,
    ];
    Some((r, [ju, jv], [x, y, iz]))
}

#[inline]
pub fn mahalanobis2(r: &P2, i: &[f64; 3]) -> f64 {
    i[0] * r[0] * r[0] + 2.0 * i[1] * r[0] * r[1] + i[2] * r[1] * r[1]
}

/// Gaussian prior on the pose.
#[derive(Clone, Copy)]
pub struct Prior<'a> {
    pub mean: &'a Pose,
    pub info: &'a M6,
}

pub struct Refined {
    pub pose: Pose,
    /// Information contributed by the measurements alone.
    pub info: M6,
    /// Weighted RMS residual in pixels over inliers.
    pub rms: f64,
    pub inliers: usize,
    /// Robust sigma of the normalised residuals.
    pub sigma: f64,
}

/// Robust Gauss-Newton refinement with Tukey weights and optional prior.
/// `weights` receives the final robust weight of each observation.
pub fn refine(
    start: &Pose, cam: &Camera, obs: &[Obs], prior: Option<Prior>, iters: usize,
    sigma_floor: f64, weights: &mut Vec<f64>,
) -> Option<Refined> {
    if obs.len() < 4 {
        return None;
    }
    let mut pose = *start;
    let mut info = [[0.0; 6]; 6];
    let mut res: Vec<f64> = Vec::with_capacity(obs.len());
    let mut sorted: Vec<f64> = Vec::with_capacity(obs.len());
    let mut sigma = sigma_floor;
    weights.clear();
    weights.resize(obs.len(), 0.0);
    for it in 0..=iters {
        res.clear();
        for o in obs {
            res.push(match pose.project(cam, &[o.p[0], o.p[1], 0.0]) {
                Some(uv) => mahalanobis2(&[o.uv[0] - uv[0], o.uv[1] - uv[1]], &o.info).sqrt(),
                None => f64::MAX,
            });
        }
        sorted.clear();
        sorted.extend_from_slice(&res);
        let mid = sorted.len() / 2;
        sorted.select_nth_unstable_by(mid, f64::total_cmp);
        // Median of a 2-D Rayleigh variable is 1.177 sigma.
        sigma = (sorted[mid] / 1.177).max(sigma_floor);
        let c = 4.0 * sigma;
        info = [[0.0; 6]; 6];
        let mut g = [0.0; 6];
        for (k, o) in obs.iter().enumerate() {
            let e = res[k] / c;
            if e >= 1.0 {
                weights[k] = 0.0;
                continue;
            }
            let w = (1.0 - e * e).powi(2);
            weights[k] = w;
            let Some((r, [ju, jv], _)) = linearize(&pose, cam, o) else { continue };
            let [a, b, d] = [o.info[0] * w, o.info[1] * w, o.info[2] * w];
            for i in 0..6 {
                let ai = ju[i] * a + jv[i] * b;
                let bi = ju[i] * b + jv[i] * d;
                g[i] += ai * r[0] + bi * r[1];
                for j in 0..=i {
                    info[i][j] += ai * ju[j] + bi * jv[j];
                }
            }
        }
        for i in 0..6 {
            for j in i + 1..6 {
                info[i][j] = info[j][i];
            }
        }
        if it == iters {
            break;
        }
        let mut a = info;
        if let Some(p) = &prior {
            let d = p.mean.boxminus(&pose);
            // Scale the prior with sigma so that both terms share units.
            let s2 = sigma * sigma;
            for i in 0..6 {
                for j in 0..6 {
                    a[i][j] += p.info[i][j] * s2;
                    g[i] += p.info[i][j] * s2 * d[j];
                }
            }
        }
        for (i, row) in a.iter_mut().enumerate() {
            row[i] += 1e-9 * (1.0 + row[i]);
        }
        if !cholesky_solve(&mut a, &mut g) {
            return None;
        }
        pose = pose.boxplus(&g);
        if !(pose.t[2] > 1e-3) {
            return None;
        }
        if it >= 2 && it + 2 < iters && g.iter().all(|v| v.abs() < 1e-7) {
            // Converged: jump to the final evaluation.
            let mut w = std::mem::take(weights);
            let r = refine(&pose, cam, obs, None, 0, sigma_floor, &mut w);
            *weights = w;
            return r;
        }
    }
    let (mut s, mut n, mut inl) = (0.0, 0.0, 0);
    for (k, o) in obs.iter().enumerate() {
        if weights[k] > 0.0 {
            inl += 1;
            if let Some(uv) = pose.project(cam, &[o.p[0], o.p[1], 0.0]) {
                s += weights[k] * ((o.uv[0] - uv[0]).powi(2) + (o.uv[1] - uv[1]).powi(2));
                n += weights[k];
            }
        }
    }
    let s2 = 1.0 / (sigma * sigma);
    for row in info.iter_mut() {
        for v in row.iter_mut() {
            *v *= s2;
        }
    }
    Some(Refined { pose, info, rms: (s / f64::max(n, 1e-9)).sqrt(), inliers: inl, sigma })
}

/// Initial pose from a homography, polished against the correspondences.
pub fn pose_from_matches(h: &M3, cam: &Camera, obs: &[Obs]) -> Option<Pose> {
    let p = Pose::from_homography(h, cam)?;
    let mut w = Vec::new();
    Some(refine(&p, cam, obs, None, 8, 0.7, &mut w).map_or(p, |r| r.pose))
}

pub fn homography_error(h: &M3, o: &Obs) -> f64 {
    let q = apply(h, o.p[0], o.p[1]);
    ((q[0] - o.uv[0]).powi(2) + (q[1] - o.uv[1]).powi(2)).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scene(pose: &Pose, cam: &Camera) -> Vec<Obs> {
        (0..40)
            .map(|i| {
                let p = [((i * 7) % 11) as f64 / 11.0 - 0.45, ((i * 5) % 13) as f64 / 13.0 - 0.45];
                let uv = pose.project(cam, &[p[0], p[1], 0.0]).unwrap();
                Obs { p, uv, info: [1.0, 0.0, 1.0] }
            })
            .collect()
    }

    #[test]
    fn decomposition_and_refinement_recover_pose() {
        let cam = Camera { f: 540.0, cx: 320.0, cy: 180.0 };
        let truth = Pose { r: so3_exp(&[0.9, -0.3, 0.4]), t: [0.1, -0.05, 1.6] };
        let mut obs = scene(&truth, &cam);
        let p0 = Pose::from_homography(&truth.homography(&cam), &cam).unwrap();
        assert!(p0.boxminus(&truth).iter().all(|v| v.abs() < 1e-6));
        // Outliers must not move the solution.
        for k in 0..8 {
            obs[k * 5].uv[0] += 25.0;
        }
        let start = truth.boxplus(&[0.05, -0.04, 0.03, 0.02, -0.02, 0.05]);
        let r = refine(&start, &cam, &obs, None, 12, 0.2, &mut Vec::new()).unwrap();
        assert!(r.pose.boxminus(&truth).iter().all(|v| v.abs() < 1e-5), "{:?}", r.pose.boxminus(&truth));
        assert_eq!(r.inliers, 32);
    }

    #[test]
    fn jacobian_matches_finite_differences() {
        let cam = Camera { f: 540.0, cx: 320.0, cy: 180.0 };
        let pose = Pose { r: so3_exp(&[0.5, 0.3, -0.2]), t: [0.2, 0.1, 1.4] };
        let o = Obs { p: [0.3, -0.2], uv: [0.0, 0.0], info: [1.0, 0.0, 1.0] };
        let (r0, j, _) = linearize(&pose, &cam, &o).unwrap();
        for k in 0..6 {
            let mut d = [0.0; 6];
            d[k] = 1e-6;
            let (r1, _, _) = linearize(&pose.boxplus(&d), &cam, &o).unwrap();
            for a in 0..2 {
                let num = -(r1[a] - r0[a]) / 1e-6;
                assert!((num - j[a][k]).abs() < 1e-2, "axis {a} param {k}: {num} vs {}", j[a][k]);
            }
        }
    }
}
