//! Reference image compiler and its compact binary format.

use crate::corner::{distribute, min_eigen, Corner, FastDetector};
use crate::image::{Gray, Pyramid};
use crate::orb::{describe, hamming, orientation, Desc, PATCH_R};

/// Long side of the tracking template in pixels.
pub const TEMPLATE_SIDE: usize = 640;
pub const TEMPLATE_LEVELS: usize = 5;
const MAGIC: &[u8; 4] = b"PLF1";

/// A descriptor observed in one simulated view of the reference image.
#[derive(Clone, Copy, Debug)]
pub struct Feature {
    /// Plane coordinates: origin at the centre, image width = 1.
    pub x: f32,
    pub y: f32,
    /// Orientation expressed in the plane, radians.
    pub angle: f32,
    /// Plane units covered by one pixel of the view (log2).
    pub log_scale: f32,
    pub desc: Desc,
}

#[derive(Clone)]
pub struct Target {
    /// Template size at level 0.
    pub w: usize,
    pub h: usize,
    pub pyr: Pyramid,
    pub feats: Vec<Feature>,
    /// Trackable points for each template level, ordered so that every prefix
    /// is spread evenly over the image.
    pub points: Vec<Vec<[u16; 2]>>,
}

impl Target {
    /// Height divided by width.
    pub fn aspect(&self) -> f64 {
        self.h as f64 / self.w as f64
    }

    /// Plane coordinate of a template pixel at level `l`.
    #[inline]
    pub fn plane_of(&self, x: f32, y: f32, l: usize) -> [f64; 2] {
        let s = (1u32 << l) as f64;
        let fx = (x as f64 + 0.5) * s;
        let fy = (y as f64 + 0.5) * s;
        [(fx - self.w as f64 * 0.5) / self.w as f64, (fy - self.h as f64 * 0.5) / self.w as f64]
    }

    /// Compiles a reference image. `gray` may have any size.
    pub fn compile(gray: &Gray) -> Target {
        let tpl = fit_long_side(gray, TEMPLATE_SIDE);
        let pyr = Pyramid::from_gray(&tpl, TEMPLATE_LEVELS);
        let points = (0..TEMPLATE_LEVELS)
            .map(|l| select_points(&pyr.levels[l], [600, 300, 140, 60, 24][l]))
            .collect();
        let feats = simulate_features(&pyr);
        Target { w: tpl.w, h: tpl.h, pyr, feats, points }
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        let mut o = Vec::with_capacity(self.w * self.h + self.feats.len() * 40 + 8192);
        o.extend_from_slice(MAGIC);
        let u16_ = |o: &mut Vec<u8>, v: usize| o.extend_from_slice(&(v as u16).to_le_bytes());
        u16_(&mut o, self.w);
        u16_(&mut o, self.h);
        u16_(&mut o, self.feats.len());
        u16_(&mut o, self.points.len());
        // Structure-of-arrays with 16-bit quantisation compresses well over HTTP.
        let q = |v: f32, s: f32| ((v * s).round().clamp(-32767.0, 32767.0) as i16).to_le_bytes();
        for f in &self.feats {
            o.extend_from_slice(&q(f.x, 16000.0));
        }
        for f in &self.feats {
            o.extend_from_slice(&q(f.y, 8000.0));
        }
        for f in &self.feats {
            o.extend_from_slice(&q(f.angle, 10000.0));
        }
        for f in &self.feats {
            o.extend_from_slice(&q(f.log_scale, 2000.0));
        }
        for f in &self.feats {
            for d in f.desc {
                o.extend_from_slice(&d.to_le_bytes());
            }
        }
        for l in &self.points {
            u16_(&mut o, l.len());
            for p in l {
                u16_(&mut o, p[0] as usize);
                u16_(&mut o, p[1] as usize);
            }
        }
        // Horizontal delta filter on the template.
        let g = &self.pyr.levels[0];
        for y in 0..g.h {
            let mut prev = 0u8;
            for &v in &g.data[y * g.w..][..g.w] {
                o.push(v.wrapping_sub(prev));
                prev = v;
            }
        }
        o
    }

    pub fn from_bytes(b: &[u8]) -> Option<Target> {
        let mut r = Reader { b, i: 0 };
        if r.take(4)? != MAGIC {
            return None;
        }
        let (w, h, nf, nl) = (r.u16()?, r.u16()?, r.u16()?, r.u16()?);
        if w < 16 || h < 16 || w > 4096 || h > 4096 || nl != TEMPLATE_LEVELS {
            return None;
        }
        let xs = r.i16s(nf, 16000.0)?;
        let ys = r.i16s(nf, 8000.0)?;
        let an = r.i16s(nf, 10000.0)?;
        let sc = r.i16s(nf, 2000.0)?;
        let mut feats = Vec::with_capacity(nf);
        for i in 0..nf {
            let mut desc = [0u64; 4];
            for d in desc.iter_mut() {
                *d = u64::from_le_bytes(r.take(8)?.try_into().ok()?);
            }
            feats.push(Feature { x: xs[i], y: ys[i], angle: an[i], log_scale: sc[i], desc });
        }
        let mut points = Vec::with_capacity(nl);
        for l in 0..nl {
            let n = r.u16()?;
            let mut v = Vec::with_capacity(n);
            for _ in 0..n {
                let (x, y) = (r.u16()?, r.u16()?);
                if x >= (w >> l) || y >= (h >> l) {
                    return None;
                }
                v.push([x as u16, y as u16]);
            }
            points.push(v);
        }
        let mut data = r.take(w * h)?.to_vec();
        for row in data.chunks_exact_mut(w) {
            let mut prev = 0u8;
            for v in row {
                *v = v.wrapping_add(prev);
                prev = *v;
            }
        }
        let g = Gray::from_raw(w, h, data);
        Some(Target { w, h, pyr: Pyramid::from_gray(&g, TEMPLATE_LEVELS), feats, points })
    }
}

struct Reader<'a> {
    b: &'a [u8],
    i: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let s = self.b.get(self.i..self.i.checked_add(n)?)?;
        self.i += n;
        Some(s)
    }
    fn u16(&mut self) -> Option<usize> {
        Some(u16::from_le_bytes(self.take(2)?.try_into().ok()?) as usize)
    }
    fn i16s(&mut self, n: usize, s: f32) -> Option<Vec<f32>> {
        Some(self.take(n * 2)?.chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]]) as f32 / s).collect())
    }
}

/// Area-averaging resize that keeps the aspect ratio.
pub fn fit_long_side(g: &Gray, side: usize) -> Gray {
    let k = side as f32 / g.w.max(g.h) as f32;
    let w = ((g.w as f32 * k).round() as usize).max(32);
    let h = ((g.h as f32 * k).round() as usize).max(32);
    let mut src = g.clone();
    while src.w >= 2 * w && src.h >= 2 * h {
        src = src.half();
    }
    let mut out = Gray::default();
    if src.w == w && src.h == h {
        return src;
    }
    // 4x4 supersampling keeps fractional reductions alias free.
    out.w = w;
    out.h = h;
    out.data = Vec::with_capacity(w * h);
    let (sx, sy) = (src.w as f32 / w as f32, src.h as f32 / h as f32);
    for y in 0..h {
        for x in 0..w {
            let mut s = 0.0;
            for j in 0..4 {
                for i in 0..4 {
                    let px = (x as f32 + (i as f32 + 0.5) / 4.0) * sx - 0.5;
                    let py = (y as f32 + (j as f32 + 0.5) / 4.0) * sy - 0.5;
                    s += src.sample(px, py);
                }
            }
            out.data.push((s / 16.0 + 0.5) as u8);
        }
    }
    out
}

/// Picks well-localised points and orders them by farthest-point sampling.
fn select_points(g: &Gray, n: usize) -> Vec<[u16; 2]> {
    const R: usize = 4;
    let b = R + 2;
    if g.w <= 2 * b + 2 || g.h <= 2 * b + 2 {
        return Vec::new();
    }
    let mut score = vec![0.0f32; g.w * g.h];
    for y in b..g.h - b {
        for x in b..g.w - b {
            score[y * g.w + x] = min_eigen(g, x, y, R);
        }
    }
    let mut cand: Vec<(f32, u16, u16)> = Vec::new();
    for y in b..g.h - b {
        for x in b..g.w - b {
            let s = score[y * g.w + x];
            if s < 12.0 {
                continue;
            }
            let peak = (y - 2..=y + 2).all(|yy| {
                (x - 2..=x + 2).all(|xx| {
                    let o = score[yy * g.w + xx];
                    o < s || (o == s && (yy, xx) <= (y, x))
                })
            });
            if peak {
                cand.push((s, x as u16, y as u16));
            }
        }
    }
    cand.sort_by(|a, b| b.0.total_cmp(&a.0));
    cand.truncate(n * 4);
    // Farthest-point ordering weighted by strength.
    let mut dist = vec![f32::MAX; cand.len()];
    let mut out: Vec<[u16; 2]> = Vec::with_capacity(n);
    let gain: Vec<f32> = cand.iter().map(|c| c.0.min(4000.0).powf(0.25)).collect();
    while out.len() < n.min(cand.len()) {
        let i = (0..cand.len())
            .max_by(|&a, &b| {
                let ka = dist[a].min(1e12) * gain[a];
                let kb = dist[b].min(1e12) * gain[b];
                ka.total_cmp(&kb).then(b.cmp(&a))
            })
            .unwrap();
        if dist[i] < 4.0 {
            break;
        }
        let (px, py) = (cand[i].1, cand[i].2);
        out.push([px, py]);
        for (d, c) in dist.iter_mut().zip(&cand) {
            let q = (c.1 as f32 - px as f32).powi(2) + (c.2 as f32 - py as f32).powi(2);
            *d = d.min(q);
        }
        dist[i] = 0.0;
    }
    out
}

struct View {
    tilt_deg: f32,
    azimuth_deg: f32,
    /// Apparent width of the untilted image in pixels.
    size: f32,
    budget: usize,
}

fn views() -> Vec<View> {
    let mut v = Vec::new();
    for (size, budget) in
        [(520.0, 320), (410.0, 280), (320.0, 230), (250.0, 180), (195.0, 140), (150.0, 100), (115.0, 60)]
    {
        v.push(View { tilt_deg: 0.0, azimuth_deg: 0.0, size, budget });
    }
    for az in [0.0, 45.0, 90.0, 135.0] {
        for (size, budget) in [(500.0, 180), (360.0, 140), (255.0, 100), (180.0, 60)] {
            v.push(View { tilt_deg: 47.0, azimuth_deg: az, size, budget });
        }
    }
    for k in 0..6 {
        for (size, budget) in [(520.0, 140), (370.0, 110), (260.0, 70)] {
            v.push(View { tilt_deg: 63.0, azimuth_deg: k as f32 * 30.0, size, budget });
        }
    }
    v
}

fn simulate_features(pyr: &Pyramid) -> Vec<Feature> {
    let base = &pyr.levels[0];
    let (tw, th) = (base.w as f32, base.h as f32);
    let long = tw.max(th) / tw;
    let mut out: Vec<Feature> = Vec::new();
    let mut det = FastDetector::default();
    let mut corners: Vec<Corner> = Vec::new();
    let mut tmp = Vec::new();
    let mut blur = Gray::default();
    for v in views() {
        // View size refers to the long side, so portrait images behave alike.
        let s = v.size / long;
        let ct = v.tilt_deg.to_radians().cos();
        let (sa, ca) = v.azimuth_deg.to_radians().sin_cos();
        // Plane to view: rotate by -az, squash one axis, rotate back.
        let m = [
            s * (ca * ca + sa * sa * ct), s * (ca * sa * (1.0 - ct)),
            s * (ca * sa * (1.0 - ct)), s * (sa * sa + ca * ca * ct),
        ];
        let d = m[0] * m[3] - m[1] * m[2];
        let mi = [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d];
        let (hw, hh) = (0.5f32, 0.5 * th / tw);
        let ex = m[0].abs() * hw + m[1].abs() * hh;
        let ey = m[2].abs() * hw + m[3].abs() * hh;
        let pad = PATCH_R as f32 + 4.0;
        let (vw, vh) = ((2.0 * (ex + pad)).ceil() as usize, (2.0 * (ey + pad)).ceil() as usize);
        let (cx, cy) = (vw as f32 * 0.5, vh as f32 * 0.5);
        // Sample from the template level just above the view resolution.
        let density = tw / s;
        let lv = if density >= 4.0 { 2 } else if density >= 2.0 { 1 } else { 0 };
        let src = &pyr.levels[lv];
        let ls = src.w as f32;
        let mut img = Gray::new(vw, vh);
        const SS: usize = 3;
        for y in 0..vh {
            for x in 0..vw {
                let mut acc = 0.0;
                for j in 0..SS {
                    for i in 0..SS {
                        let px = x as f32 + (i as f32 + 0.5) / SS as f32 - cx;
                        let py = y as f32 + (j as f32 + 0.5) / SS as f32 - cy;
                        let u = mi[0] * px + mi[1] * py;
                        let w = mi[2] * px + mi[3] * py;
                        acc += src.sample((u + hw) * ls - 0.5, (w + hh) * ls - 0.5);
                    }
                }
                img.data[y * vw + x] = (acc / (SS * SS) as f32 + 0.5) as u8;
            }
        }
        img.blur7_into(&mut tmp, &mut blur);
        let mut thr = 22u8;
        loop {
            det.detect(&img, PATCH_R + 1, thr, &mut corners);
            // The replicated padding outside the page carries no real corners.
            corners.retain(|c| {
                let (px, py) = (c.x as f32 + 0.5 - cx, c.y as f32 + 0.5 - cy);
                let u = mi[0] * px + mi[1] * py;
                let w = mi[2] * px + mi[3] * py;
                u.abs() < hw - 3.0 / s && w.abs() < hh - 3.0 / s
            });
            if corners.len() >= v.budget * 3 || thr <= 6 {
                break;
            }
            thr = thr * 2 / 3;
        }
        distribute(&mut corners, vw, vh, v.budget);
        let frontal = v.tilt_deg == 0.0;
        for c in &corners {
            let a = orientation(&img, c.x as usize, c.y as usize);
            let desc = describe(&blur, c.x as usize, c.y as usize, a);
            let (px, py) = (c.x as f32 + 0.5 - cx, c.y as f32 + 0.5 - cy);
            let (sn, cs) = a.sin_cos();
            let f = Feature {
                x: mi[0] * px + mi[1] * py,
                y: mi[2] * px + mi[3] * py,
                angle: (mi[2] * cs + mi[3] * sn).atan2(mi[0] * cs + mi[1] * sn),
                log_scale: (1.0 / (s * ct.sqrt())).log2(),
                desc,
            };
            let covered = !frontal
                && out.iter().any(|o| {
                    (o.x - f.x).abs() < 0.012
                        && (o.y - f.y).abs() < 0.012
                        && (o.log_scale - f.log_scale).abs() < 0.3
                        && hamming(&o.desc, &f.desc) < 28
                });
            if !covered {
                out.push(f);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::math::Rng;

    pub fn texture(w: usize, h: usize, seed: u64) -> Gray {
        let mut r = Rng::new(seed);
        let mut g = Gray::from_raw(w, h, vec![128; w * h]);
        for _ in 0..260 {
            let (x0, y0) = (r.below(w), r.below(h));
            let (bw, bh) = (6 + r.below(w / 7), 6 + r.below(h / 7));
            let v = r.below(256) as u8;
            for y in y0..(y0 + bh).min(h) {
                for x in x0..(x0 + bw).min(w) {
                    g.data[y * w + x] = v;
                }
            }
        }
        g
    }

    #[test]
    fn serialisation_roundtrip() {
        let t = Target::compile(&texture(500, 380, 3));
        let u = Target::from_bytes(&t.to_bytes()).unwrap();
        assert_eq!((t.w, t.h), (u.w, u.h));
        assert_eq!(t.feats.len(), u.feats.len());
        assert_eq!(t.points, u.points);
        assert_eq!(t.pyr.levels[0].data, u.pyr.levels[0].data);
        assert_eq!(t.feats[5].desc, u.feats[5].desc);
        assert!((t.feats[5].x - u.feats[5].x).abs() < 1e-3);
        assert!(Target::from_bytes(&t.to_bytes()[..900]).is_none());
        assert!(Target::from_bytes(b"nope").is_none());
    }
}
