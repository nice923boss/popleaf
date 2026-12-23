//! Adaptive Kalman smoothing of the 6DoF pose.
//!
//! The overlay is drawn on the very frame it was measured on, so lag shows up
//! as swimming and noise shows up as jitter. The filter follows the
//! measurement while the camera moves and integrates over time while it rests.

use crate::math::{cholesky_solve, spd_inverse};
use crate::pose::{Pose, M6, V6};

/// Resting process noise per frame at 30 fps: radians, page widths.
const Q_MIN: V6 = [2.2e-4, 2.2e-4, 1.2e-4, 6e-5, 6e-5, 2.5e-4];

#[derive(Clone)]
pub struct Smoother {
    pose: Pose,
    vel: V6,
    cov: M6,
    /// Running excess of innovation energy over measurement noise.
    energy: V6,
    fresh: bool,
    /// The velocity is known although no pose is.
    moving: bool,
}

impl Default for Smoother {
    fn default() -> Self {
        Smoother { pose: Pose::IDENTITY, vel: [0.0; 6], cov: [[0.0; 6]; 6], energy: [0.0; 6], fresh: true, moving: false }
    }
}

impl Smoother {
    pub fn reset(&mut self) {
        *self = Smoother::default();
    }

    pub fn pose(&self) -> &Pose {
        &self.pose
    }

    /// Follows a change of focal length without registering it as motion.
    pub fn scale_depth(&mut self, k: f64) {
        self.pose.t[2] *= k;
    }

    pub fn predict(&self, dt: f64) -> Pose {
        if self.fresh {
            return self.pose;
        }
        let k = dt.min(0.12);
        self.pose.boxplus(&self.vel.map(|v| v * k))
    }

    /// Advances without a measurement; motion decays quickly.
    pub fn coast(&mut self, dt: f64) {
        self.pose = self.predict(dt);
        self.vel = self.vel.map(|v| v * 0.6);
        self.energy = std::array::from_fn(|i| self.energy[i].max(1e-4));
    }

    /// Restarts at a pose found by detection, `dt` after the current one. The
    /// distance covered is kept as velocity so the next prediction lands close.
    pub fn jump(&mut self, z: &Pose, dt: f64) {
        let step = z.boxminus(&self.pose);
        let moved = |r: std::ops::Range<usize>| step[r].iter().map(|v| v * v).sum::<f64>().sqrt();
        let plausible = !self.fresh && moved(0..3) < 0.6 && moved(3..6) < 0.8;
        self.reset();
        if plausible {
            self.vel = step.map(|v| v / dt.clamp(0.004, 0.2));
            self.moving = true;
        }
    }

    pub fn update(&mut self, z: &Pose, info: &M6, dt: f64) -> Pose {
        let Some(mut r) = spd_inverse(info) else {
            return self.pose;
        };
        // Neighbouring patches share errors, so the raw covariance is optimistic.
        for (i, row) in r.iter_mut().enumerate() {
            for v in row.iter_mut() {
                *v *= 3.0;
            }
            row[i] += 1e-12;
        }
        if self.fresh {
            self.pose = *z;
            if !std::mem::take(&mut self.moving) {
                self.vel = [0.0; 6];
            }
            self.cov = r;
            self.energy = [1e-5; 6];
            self.fresh = false;
            return self.pose;
        }
        let dt = dt.clamp(0.004, 0.2);
        let frames = dt * 30.0;
        let pred = self.predict(dt);
        let d = z.boxminus(&pred);
        let mut p = self.cov;
        for i in 0..6 {
            let excess = (d[i] * d[i] - r[i][i] - self.cov[i][i]).max(0.0);
            self.energy[i] += 0.3 * (excess - self.energy[i]);
            let mut q = (Q_MIN[i] * Q_MIN[i] * frames).max(self.energy[i]);
            // Sudden motion: trust the measurement right away.
            if d[i] * d[i] > 7.0 * (r[i][i] + self.cov[i][i] + q) {
                q = d[i] * d[i];
            }
            p[i][i] += q;
        }
        // delta = P (P + R)^-1 d
        let mut s = p;
        for i in 0..6 {
            for j in 0..6 {
                s[i][j] += r[i][j];
            }
        }
        let mut y = d;
        let mut sc = s;
        if !cholesky_solve(&mut sc, &mut y) {
            self.pose = *z;
            return self.pose;
        }
        let delta: V6 = std::array::from_fn(|i| (0..6).map(|j| p[i][j] * y[j]).sum());
        let new = pred.boxplus(&delta);
        // P <- P - P S^-1 P
        if let Some(si) = spd_inverse(&s) {
            let mut ps = [[0.0; 6]; 6];
            for i in 0..6 {
                for j in 0..6 {
                    ps[i][j] = (0..6).map(|k| p[i][k] * si[k][j]).sum();
                }
            }
            for i in 0..6 {
                for j in 0..=i {
                    let v = p[i][j] - (0..6).map(|k| ps[i][k] * p[k][j]).sum::<f64>();
                    self.cov[i][j] = v;
                    self.cov[j][i] = v;
                }
            }
        }
        let step = new.boxminus(&self.pose);
        for i in 0..6 {
            let v = step[i] / dt;
            // Velocity counts only when it stands out from the noise.
            let noise = (r[i][i] + self.cov[i][i]).sqrt() / dt;
            let trust = (v * v / (v * v + 4.0 * noise * noise)).clamp(0.0, 1.0);
            self.vel[i] += 0.55 * (v * trust - self.vel[i]);
        }
        self.pose = new;
        new
    }
}
