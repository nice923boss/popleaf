//! Plane-to-image homographies.

use crate::math::*;

pub type P2 = [f64; 2];

#[inline]
pub fn apply(h: &M3, x: f64, y: f64) -> P2 {
    let w = 1.0 / (h[6] * x + h[7] * y + h[8]);
    [(h[0] * x + h[1] * y + h[2]) * w, (h[3] * x + h[4] * y + h[5]) * w]
}

/// Exact homography through four correspondences.
pub fn from4(src: &[P2; 4], dst: &[P2; 4]) -> Option<M3> {
    let mut a = [[0.0f64; 9]; 8];
    for i in 0..4 {
        let ([x, y], [u, v]) = (src[i], dst[i]);
        a[i * 2] = [x, y, 1.0, 0.0, 0.0, 0.0, -u * x, -u * y, u];
        a[i * 2 + 1] = [0.0, 0.0, 0.0, x, y, 1.0, -v * x, -v * y, v];
    }
    for c in 0..8 {
        let p = (c..8).max_by(|&i, &j| a[i][c].abs().total_cmp(&a[j][c].abs()))?;
        if a[p][c].abs() < 1e-12 {
            return None;
        }
        a.swap(c, p);
        let inv = 1.0 / a[c][c];
        for r in c + 1..8 {
            let f = a[r][c] * inv;
            if f != 0.0 {
                for k in c..9 {
                    a[r][k] -= f * a[c][k];
                }
            }
        }
    }
    let mut h = [0.0; 9];
    h[8] = 1.0;
    for r in (0..8).rev() {
        let mut s = a[r][8];
        for k in r + 1..8 {
            s -= a[r][k] * h[k];
        }
        h[r] = s / a[r][r];
    }
    h.iter().all(|v| v.is_finite()).then_some(h)
}

/// Similarity that centres points and scales them to unit spread.
fn normalizer(p: impl Iterator<Item = P2> + Clone) -> (M3, M3) {
    let (mut mx, mut my, mut n) = (0.0, 0.0, 0.0);
    for [x, y] in p.clone() {
        mx += x;
        my += y;
        n += 1.0;
    }
    mx /= n;
    my /= n;
    let mut s = 0.0;
    for [x, y] in p {
        s += ((x - mx).powi(2) + (y - my).powi(2)).sqrt();
    }
    let s = (s / n).max(1e-9) / std::f64::consts::SQRT_2;
    let k = 1.0 / s;
    (
        [k, 0.0, -mx * k, 0.0, k, -my * k, 0.0, 0.0, 1.0],
        [s, 0.0, mx, 0.0, s, my, 0.0, 0.0, 1.0],
    )
}

/// Weighted least squares homography from four or more correspondences.
pub fn fit(src: &[P2], dst: &[P2], w: Option<&[f64]>) -> Option<M3> {
    if src.len() < 4 {
        return None;
    }
    let (ts, _) = normalizer(src.iter().copied());
    let (td, tdi) = normalizer(dst.iter().copied());
    let mut a = [[0.0f64; 8]; 8];
    let mut b = [0.0f64; 8];
    for i in 0..src.len() {
        let wi = w.map_or(1.0, |w| w[i]);
        if wi <= 0.0 {
            continue;
        }
        let [x, y] = apply(&ts, src[i][0], src[i][1]);
        let [u, v] = apply(&td, dst[i][0], dst[i][1]);
        let r1 = [x, y, 1.0, 0.0, 0.0, 0.0, -u * x, -u * y];
        let r2 = [0.0, 0.0, 0.0, x, y, 1.0, -v * x, -v * y];
        for p in 0..8 {
            for q in 0..=p {
                a[p][q] += wi * (r1[p] * r1[q] + r2[p] * r2[q]);
            }
            b[p] += wi * (r1[p] * u + r2[p] * v);
        }
    }
    for (p, row) in a.iter_mut().enumerate() {
        row[p] += 1e-10;
    }
    if !cholesky_solve(&mut a, &mut b) {
        return None;
    }
    let h = [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1.0];
    Some(mul(&tdi, &mul(&h, &ts)))
}

/// Rejects mirrored, folded or absurdly stretched plane projections.
/// `hw`, `hh` are the half extents of the plane rectangle.
pub fn is_plausible(h: &M3, hw: f64, hh: f64) -> bool {
    let mut q = [[0.0; 2]; 4];
    let sign = (h[8]).signum();
    for (i, (x, y)) in [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)].into_iter().enumerate() {
        let w = h[6] * x + h[7] * y + h[8];
        if w * sign <= 1e-9 {
            return false;
        }
        q[i] = apply(h, x, y);
    }
    let mut area = 0.0;
    let (mut lo, mut hi) = (f64::MAX, 0.0f64);
    for i in 0..4 {
        let (a, b, c) = (q[i], q[(i + 1) % 4], q[(i + 2) % 4]);
        let cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        if cr <= 0.0 {
            return false;
        }
        area += a[0] * b[1] - a[1] * b[0];
        let l = ((b[0] - a[0]).powi(2) + (b[1] - a[1]).powi(2)).sqrt();
        lo = lo.min(l);
        hi = hi.max(l);
    }
    area * 0.5 > 24.0 * 24.0 && lo > 8.0 && hi / lo < 12.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recovers_homography() {
        let h = [310.0, 40.0, 320.0, -25.0, 280.0, 180.0, 0.12, -0.3, 1.0];
        let src: Vec<P2> = (0..20)
            .map(|i| [((i * 7) % 11) as f64 / 11.0 - 0.5, ((i * 5) % 13) as f64 / 13.0 - 0.5])
            .collect();
        let dst: Vec<P2> = src.iter().map(|p| apply(&h, p[0], p[1])).collect();
        for est in [
            fit(&src, &dst, None).unwrap(),
            from4(&[src[0], src[1], src[2], src[3]], &[dst[0], dst[1], dst[2], dst[3]]).unwrap(),
        ] {
            for i in 0..9 {
                assert!((est[i] / est[8] - h[i]).abs() < 1e-4, "{i}: {} {}", est[i] / est[8], h[i]);
            }
        }
        assert!(is_plausible(&h, 0.5, 0.5));
        let mirrored = [-310.0, 40.0, 320.0, -25.0, 280.0, 180.0, 0.0, 0.0, 1.0];
        assert!(!is_plausible(&mirrored, 0.5, 0.5));
    }
}
