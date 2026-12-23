//! Predicts how well a reference image will scan before it goes public.

use crate::engine::{Engine, State};
use crate::image::Gray;
use crate::math::{mul, normalize, so3_exp, Rng};
use crate::pose::{Camera, Pose};
use crate::target::Target;

pub const HEAT_N: usize = 24;

#[derive(Clone, Debug)]
pub struct Rating {
    /// 0 to 5.
    pub stars: f32,
    pub features: usize,
    pub points: usize,
    /// Share of the image area that carries trackable detail, 0..1.
    pub coverage: f32,
    /// Share of simulated phone views that locked on.
    pub scan_rate: f32,
    /// Mean share of patches that stayed registered in those views.
    pub hold: f32,
    /// `HEAT_N` x `HEAT_N` detail density, 0..255, row major.
    pub heat: Vec<u8>,
}

struct Shot {
    tilt: f64,
    azimuth: f64,
    /// Image long side relative to the frame's long side.
    size: f64,
    gain: f32,
}

pub fn rate(target: &Target) -> Rating {
    let points: usize = target.points[0].len();
    let mut cells = vec![0.0f32; HEAT_N * HEAT_N];
    for p in &target.points[0] {
        let gx = p[0] as f32 / target.w as f32 * HEAT_N as f32 - 0.5;
        let gy = p[1] as f32 / target.h as f32 * HEAT_N as f32 - 0.5;
        for (y, x) in (0..HEAT_N).flat_map(|y| (0..HEAT_N).map(move |x| (y, x))) {
            let d = (x as f32 - gx).powi(2) + (y as f32 - gy).powi(2);
            cells[y * HEAT_N + x] += (-d / 2.4).exp();
        }
    }
    let covered = cells.iter().filter(|v| **v > 0.35).count();
    let coverage = covered as f32 / cells.len() as f32;
    let heat = cells.iter().map(|v| (255.0 * (1.0 - (-v * 0.9).exp())) as u8).collect();

    let mut shots = Vec::new();
    for (tilt, size) in [(0.0, 0.8), (35.0, 0.6), (35.0, 0.35), (55.0, 0.75), (55.0, 0.45)] {
        for k in 0..if tilt == 0.0 { 1 } else { 3 } {
            shots.push(Shot { tilt, azimuth: 40.0 + k as f64 * 120.0, size, gain: 1.0 - 0.18 * k as f32 });
        }
    }
    let results: Vec<Option<f32>> = shots.iter().enumerate().map(|(i, s)| simulate(target, s, i as u64)).collect();
    let locked: Vec<f32> = results.iter().flatten().copied().collect();
    let scan_rate = locked.len() as f32 / shots.len() as f32;
    let hold = if locked.is_empty() { 0.0 } else { locked.iter().sum::<f32>() / locked.len() as f32 };

    let ramp = |v: f32, lo: f32, hi: f32| ((v - lo) / (hi - lo)).clamp(0.0, 1.0);
    let quality = 0.55 * ramp(scan_rate, 0.2, 1.0)
        + 0.25 * ramp(coverage, 0.1, 0.65)
        + 0.12 * ramp(points as f32, 60.0, 420.0)
        + 0.08 * ramp(hold, 0.4, 0.85);
    // An image that rarely locks is unusable however detailed it looks.
    let stars = 5.0 * quality.min(0.15 + scan_rate);
    Rating {
        stars: if locked.is_empty() { 0.0 } else { (stars * 2.0).round() / 2.0 },
        features: target.feats.len(),
        points,
        coverage,
        scan_rate,
        hold,
        heat,
    }
}

const VIEW_W: usize = 640;
const VIEW_H: usize = 360;

fn view(t: &Target, s: &Shot, roll: f64, shake: &[f64; 6], rng: &mut Rng) -> Vec<u8> {
    let cam = Camera { f: 0.8 * VIEW_W as f64, cx: 319.5, cy: 179.5 };
    let long = t.aspect().max(1.0);
    let (sa, ca) = s.azimuth.to_radians().sin_cos();
    let axis = normalize(&[ca, sa, 0.0]).map(|v| v * s.tilt.to_radians());
    let r = mul(&so3_exp(&axis), &so3_exp(&[0.0, 0.0, roll]));
    let pose = Pose { r, t: [0.01, -0.01, cam.f * long / (s.size * VIEW_W as f64)] }.boxplus(shake);
    render(t, &pose, &cam, s.gain, rng, VIEW_W, VIEW_H)
}

fn simulate(target: &Target, s: &Shot, seed: u64) -> Option<f32> {
    let mut rng = Rng::new(seed + 11);
    let mut engine = Engine::new(VIEW_W, VIEW_H, None);
    engine.add_target(target.clone());
    let mut hold = None;
    for i in 0..4 {
        let shake = std::array::from_fn(|_| rng.gauss() * 0.0015);
        let frame = view(target, s, seed as f64 * 0.7, &shake, &mut rng);
        let o = engine.process(&frame, i as f64 * 33.0);
        hold = (o.state == State::Tracking).then_some(o.quality);
        if hold.is_none() && i >= 2 {
            return None;
        }
    }
    hold
}

/// Share of simulated views that lock when the image fills `size` of the frame's long side.
pub fn reach(target: &Target, size: f64) -> f32 {
    let shots = [(0.0, 0.0), (20.0, 40.0), (20.0, 160.0), (40.0, 100.0), (40.0, 220.0), (40.0, 340.0)];
    let hits = shots.iter().enumerate().filter(|(i, (tilt, azimuth))| simulate(target, &Shot { tilt: *tilt, azimuth: *azimuth, size, gain: 0.95 }, *i as u64).is_some()).count();
    hits as f32 / shots.len() as f32
}

/// Whether a scanner looking for `b` would lock onto `a`.
pub fn same_image(a: &Target, b: &Target) -> bool {
    let shot = Shot { tilt: 20.0, azimuth: 60.0, size: 0.8, gain: 0.95 };
    let mut rng = Rng::new(3);
    let frame = view(a, &shot, 0.0, &[0.0; 6], &mut rng);
    let mut engine = Engine::new(VIEW_W, VIEW_H, None);
    engine.add_target(b.clone());
    (0..3).any(|i| engine.process(&frame, i as f64 * 33.0).state == State::Tracking)
}

/// Camera view of the flat image on a mid-grey table, with sensor noise.
fn render(t: &Target, pose: &Pose, cam: &Camera, gain: f32, rng: &mut Rng, w: usize, h: usize) -> Vec<u8> {
    let inv = crate::math::inv(&pose.homography(cam)).unwrap_or(crate::math::I3);
    let hh = t.aspect() * 0.5;
    let noise: Vec<f32> = (0..1021).map(|_| rng.gauss() as f32 * 2.6).collect();
    // Template level that matches the size on screen, to avoid aliasing.
    let texels = t.w as f64 * pose.t[2] / cam.f;
    let lv = (texels.log2().round().max(0.0) as usize).min(t.pyr.levels.len() - 1);
    let g: &Gray = &t.pyr.levels[lv];
    let gw = g.w as f64;
    let mut out = Vec::with_capacity(w * h);
    for y in 0..h {
        for x in 0..w {
            let mut acc = 0.0f32;
            for (dx, dy) in [(-0.25, -0.25), (0.25, -0.25), (-0.25, 0.25), (0.25, 0.25)] {
                let (u, v) = (x as f64 + dx, y as f64 + dy);
                let q = inv[6] * u + inv[7] * v + inv[8];
                let px = (inv[0] * u + inv[1] * v + inv[2]) / q;
                let py = (inv[3] * u + inv[4] * v + inv[5]) / q;
                acc += if px.abs() < 0.5 && py.abs() < hh {
                    g.sample(((px + 0.5) * gw - 0.5) as f32, ((py + hh) * gw - 0.5) as f32)
                } else {
                    150.0
                };
            }
            let n = noise[(y * w + x) * 7 % 1021];
            out.push((acc * 0.25 * gain + n).clamp(0.0, 255.0) as u8);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detailed_image_beats_flat_gradient() {
        let mut r = Rng::new(5);
        let mut g = Gray::from_raw(480, 360, vec![120; 480 * 360]);
        for _ in 0..240 {
            let (x0, y0, v) = (r.below(480), r.below(360), r.below(256) as u8);
            let (bw, bh) = (8 + r.below(50), 8 + r.below(50));
            for y in y0..(y0 + bh).min(360) {
                for x in x0..(x0 + bw).min(480) {
                    g.data[y * 480 + x] = v;
                }
            }
        }
        let good = rate(&Target::compile(&g));
        assert!(good.stars >= 4.0, "{good:?}");
        let t = Target::compile(&g);
        assert!(same_image(&t, &t));
        let flat = Gray::from_raw(480, 360, (0..480 * 360).map(|i| (i % 480 / 3) as u8).collect());
        let bad = rate(&Target::compile(&flat));
        assert!(bad.stars < 1.0, "{bad:?}");
    }
}
