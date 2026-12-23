//! Small fixed-size linear algebra. Matrices are row-major.

pub type V3 = [f64; 3];
pub type M3 = [f64; 9];

pub const I3: M3 = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];

#[inline]
pub fn mul(a: &M3, b: &M3) -> M3 {
    let mut r = [0.0; 9];
    for i in 0..3 {
        for j in 0..3 {
            r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
        }
    }
    r
}

#[inline]
pub fn mulv(a: &M3, v: &V3) -> V3 {
    [
        a[0] * v[0] + a[1] * v[1] + a[2] * v[2],
        a[3] * v[0] + a[4] * v[1] + a[5] * v[2],
        a[6] * v[0] + a[7] * v[1] + a[8] * v[2],
    ]
}

#[inline]
pub fn transpose(a: &M3) -> M3 {
    [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]]
}

pub fn det(m: &M3) -> f64 {
    m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6])
        + m[2] * (m[3] * m[7] - m[4] * m[6])
}

pub fn inv(m: &M3) -> Option<M3> {
    let d = det(m);
    if !d.is_finite() || d.abs() < 1e-18 {
        return None;
    }
    let s = 1.0 / d;
    Some([
        (m[4] * m[8] - m[5] * m[7]) * s,
        (m[2] * m[7] - m[1] * m[8]) * s,
        (m[1] * m[5] - m[2] * m[4]) * s,
        (m[5] * m[6] - m[3] * m[8]) * s,
        (m[0] * m[8] - m[2] * m[6]) * s,
        (m[2] * m[3] - m[0] * m[5]) * s,
        (m[3] * m[7] - m[4] * m[6]) * s,
        (m[1] * m[6] - m[0] * m[7]) * s,
        (m[0] * m[4] - m[1] * m[3]) * s,
    ])
}

#[inline]
pub fn dot(a: &V3, b: &V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
pub fn cross(a: &V3, b: &V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

#[inline]
pub fn norm(a: &V3) -> f64 {
    dot(a, a).sqrt()
}

pub fn normalize(a: &V3) -> V3 {
    let n = norm(a).max(1e-300);
    [a[0] / n, a[1] / n, a[2] / n]
}

/// Rodrigues formula.
pub fn so3_exp(w: &V3) -> M3 {
    let th2 = dot(w, w);
    let th = th2.sqrt();
    let (a, b) = if th < 1e-6 {
        (1.0 - th2 / 6.0, 0.5 - th2 / 24.0)
    } else {
        (th.sin() / th, (1.0 - th.cos()) / th2)
    };
    let (x, y, z) = (w[0], w[1], w[2]);
    [
        1.0 - b * (y * y + z * z),
        b * x * y - a * z,
        b * x * z + a * y,
        b * x * y + a * z,
        1.0 - b * (x * x + z * z),
        b * y * z - a * x,
        b * x * z - a * y,
        b * y * z + a * x,
        1.0 - b * (x * x + y * y),
    ]
}

pub fn so3_log(r: &M3) -> V3 {
    let c = ((r[0] + r[4] + r[8] - 1.0) * 0.5).clamp(-1.0, 1.0);
    let v = [r[7] - r[5], r[2] - r[6], r[3] - r[1]];
    let s = 0.5 * norm(&v);
    if s < 1e-7 {
        if c > 0.0 {
            return [v[0] * 0.5, v[1] * 0.5, v[2] * 0.5];
        }
        // Rotation by pi: recover the axis from the diagonal.
        let x = ((r[0] + 1.0) * 0.5).max(0.0).sqrt();
        let y = ((r[4] + 1.0) * 0.5).max(0.0).sqrt() * if r[1] < 0.0 { -1.0 } else { 1.0 };
        let z = ((r[8] + 1.0) * 0.5).max(0.0).sqrt() * if r[2] < 0.0 { -1.0 } else { 1.0 };
        let p = std::f64::consts::PI;
        return [x * p, y * p, z * p];
    }
    let th = s.atan2(c);
    let k = 0.5 * th / s;
    [v[0] * k, v[1] * k, v[2] * k]
}

/// Re-orthonormalises a rotation that accumulated rounding error.
pub fn orthonormalize(r: &M3) -> M3 {
    let x = normalize(&[r[0], r[3], r[6]]);
    let y0 = [r[1], r[4], r[7]];
    let d = dot(&x, &y0);
    let y = normalize(&[y0[0] - d * x[0], y0[1] - d * x[1], y0[2] - d * x[2]]);
    let z = cross(&x, &y);
    [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]
}

/// Solves `a x = b` for symmetric positive definite `a`. Result lands in `b`.
pub fn cholesky_solve<const N: usize>(a: &mut [[f64; N]; N], b: &mut [f64; N]) -> bool {
    for j in 0..N {
        let mut d = a[j][j];
        for k in 0..j {
            d -= a[j][k] * a[j][k];
        }
        if !(d > 1e-300) {
            return false;
        }
        let d = d.sqrt();
        a[j][j] = d;
        for i in j + 1..N {
            let mut s = a[i][j];
            for k in 0..j {
                s -= a[i][k] * a[j][k];
            }
            a[i][j] = s / d;
        }
    }
    for i in 0..N {
        let mut s = b[i];
        for k in 0..i {
            s -= a[i][k] * b[k];
        }
        b[i] = s / a[i][i];
    }
    for i in (0..N).rev() {
        let mut s = b[i];
        for k in i + 1..N {
            s -= a[k][i] * b[k];
        }
        b[i] = s / a[i][i];
    }
    b.iter().all(|v| v.is_finite())
}

/// Inverse of a symmetric positive definite matrix.
pub fn spd_inverse<const N: usize>(a: &[[f64; N]; N]) -> Option<[[f64; N]; N]> {
    let mut out = [[0.0; N]; N];
    for c in 0..N {
        let mut m = *a;
        let mut e = [0.0; N];
        e[c] = 1.0;
        if !cholesky_solve(&mut m, &mut e) {
            return None;
        }
        for r in 0..N {
            out[r][c] = e[r];
        }
    }
    Some(out)
}

/// Deterministic generator, so detection behaves identically on every device.
#[derive(Clone)]
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Rng(seed ^ 0x9E37_79B9_7F4A_7C15)
    }
    #[inline]
    pub fn next_u32(&mut self) -> u32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 32) as u32
    }
    #[inline]
    pub fn below(&mut self, n: usize) -> usize {
        ((self.next_u32() as u64 * n as u64) >> 32) as usize
    }
    #[inline]
    pub fn unit(&mut self) -> f64 {
        self.next_u32() as f64 / 4294967296.0
    }
    pub fn gauss(&mut self) -> f64 {
        let u = self.unit().max(1e-12);
        let v = self.unit();
        (-2.0 * u.ln()).sqrt() * (std::f64::consts::TAU * v).cos()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exp_log_roundtrip() {
        for w in [[0.1, -0.2, 0.3], [1.0, 2.0, -0.5], [1e-9, 0.0, 0.0], [0.0, 3.0, 0.2]] {
            let back = so3_log(&so3_exp(&w));
            for i in 0..3 {
                assert!((w[i] - back[i]).abs() < 1e-6, "{w:?} vs {back:?}");
            }
        }
    }

    #[test]
    fn cholesky_solves() {
        let mut a = [[4.0, 1.0, 0.5], [1.0, 3.0, 0.2], [0.5, 0.2, 2.0]];
        let mut b = [1.0, 2.0, 3.0];
        let (a0, b0) = (a, b);
        assert!(cholesky_solve(&mut a, &mut b));
        for i in 0..3 {
            let s: f64 = (0..3).map(|j| a0[i][j] * b[j]).sum();
            assert!((s - b0[i]).abs() < 1e-10);
        }
    }

    #[test]
    fn inverse_is_inverse() {
        let m = [2.0, 0.1, 5.0, 0.3, 1.5, -2.0, 0.001, 0.002, 1.0];
        let p = mul(&m, &inv(&m).unwrap());
        for i in 0..9 {
            assert!((p[i] - I3[i]).abs() < 1e-10);
        }
    }
}
