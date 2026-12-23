//! 8-bit grayscale images and pyramids.

#[derive(Clone, Default)]
pub struct Gray {
    pub w: usize,
    pub h: usize,
    pub data: Vec<u8>,
}

impl Gray {
    pub fn new(w: usize, h: usize) -> Self {
        Gray { w, h, data: vec![0; w * h] }
    }

    pub fn from_raw(w: usize, h: usize, data: Vec<u8>) -> Self {
        assert_eq!(data.len(), w * h);
        Gray { w, h, data }
    }

    pub fn from_rgba(w: usize, h: usize, rgba: &[u8]) -> Self {
        let data = rgba
            .chunks_exact(4)
            .take(w * h)
            .map(|p| ((p[0] as u32 * 77 + p[1] as u32 * 150 + p[2] as u32 * 29 + 128) >> 8) as u8)
            .collect();
        Gray { w, h, data }
    }

    #[inline(always)]
    pub fn at(&self, x: usize, y: usize) -> u8 {
        self.data[y * self.w + x]
    }

    /// Bilinear sample, clamped to the border. Pixel centres sit on integers.
    #[inline]
    pub fn sample(&self, x: f32, y: f32) -> f32 {
        let x = x.clamp(0.0, (self.w - 1) as f32 - 0.001);
        let y = y.clamp(0.0, (self.h - 1) as f32 - 0.001);
        let (xi, yi) = (x as usize, y as usize);
        let (fx, fy) = (x - xi as f32, y - yi as f32);
        let i = yi * self.w + xi;
        let d = &self.data;
        let a = d[i] as f32 + (d[i + 1] as f32 - d[i] as f32) * fx;
        let j = i + self.w;
        let b = d[j] as f32 + (d[j + 1] as f32 - d[j] as f32) * fx;
        a + (b - a) * fy
    }

    #[inline]
    pub fn contains(&self, x: f32, y: f32, margin: f32) -> bool {
        x >= margin && y >= margin && x < self.w as f32 - margin && y < self.h as f32 - margin
    }

    /// Half-size image, 2x2 mean. Level coordinates relate by
    /// `x_half = (x_full - 0.5) / 2`.
    pub fn half_into(&self, out: &mut Gray) {
        let (w, h) = (self.w / 2, self.h / 2);
        out.w = w;
        out.h = h;
        out.data.resize(w * h, 0);
        for y in 0..h {
            let r0 = &self.data[2 * y * self.w..][..2 * w];
            let r1 = &self.data[(2 * y + 1) * self.w..][..2 * w];
            let o = &mut out.data[y * w..][..w];
            for x in 0..w {
                let s = r0[2 * x] as u16 + r0[2 * x + 1] as u16 + r1[2 * x] as u16 + r1[2 * x + 1] as u16;
                o[x] = ((s + 2) >> 2) as u8;
            }
        }
    }

    pub fn half(&self) -> Gray {
        let mut o = Gray::default();
        self.half_into(&mut o);
        o
    }

    /// Bilinear resize. Suited to factors between 0.5 and 1.
    pub fn resize_into(&self, w: usize, h: usize, out: &mut Gray) {
        out.w = w;
        out.h = h;
        out.data.resize(w * h, 0);
        let sx = self.w as f32 / w as f32;
        let sy = self.h as f32 / h as f32;
        let cols: Vec<(u32, i32)> = (0..w)
            .map(|x| {
                let fx = ((x as f32 + 0.5) * sx - 0.5).clamp(0.0, (self.w - 1) as f32 - 0.001);
                (fx as u32, ((fx - fx.floor()) * 128.0) as i32)
            })
            .collect();
        for y in 0..h {
            let fy = ((y as f32 + 0.5) * sy - 0.5).clamp(0.0, (self.h - 1) as f32 - 0.001);
            let yi = fy as usize;
            let wy = ((fy - yi as f32) * 128.0) as i32;
            let r0 = &self.data[yi * self.w..][..self.w];
            let r1 = &self.data[(yi + 1) * self.w..][..self.w];
            let o = &mut out.data[y * w..][..w];
            for (o, &(xi, wx)) in o.iter_mut().zip(&cols) {
                let xi = xi as usize;
                let a = r0[xi] as i32 * (128 - wx) + r0[xi + 1] as i32 * wx;
                let b = r1[xi] as i32 * (128 - wx) + r1[xi + 1] as i32 * wx;
                *o = ((a * (128 - wy) + b * wy + 8192) >> 14) as u8;
            }
        }
    }

    /// Separable binomial-like blur with a 7-tap kernel (sigma about 1.6).
    pub fn blur7_into(&self, tmp: &mut Vec<u16>, out: &mut Gray) {
        const K: [u32; 4] = [64, 54, 30, 12]; // centre, +-1, +-2, +-3; sums to 256
        let (w, h) = (self.w, self.h);
        tmp.resize(w * h, 0);
        out.w = w;
        out.h = h;
        out.data.resize(w * h, 0);
        for y in 0..h {
            let s = &self.data[y * w..][..w];
            let t = &mut tmp[y * w..][..w];
            for x in 0..w {
                if x >= 3 && x + 3 < w {
                    let win = &s[x - 3..x + 4];
                    t[x] = (win[3] as u32 * K[0]
                        + (win[2] as u32 + win[4] as u32) * K[1]
                        + (win[1] as u32 + win[5] as u32) * K[2]
                        + (win[0] as u32 + win[6] as u32) * K[3]) as u16;
                } else {
                    let g = |i: isize| s[i.clamp(0, w as isize - 1) as usize] as u32;
                    let x = x as isize;
                    t[x as usize] = (g(x) * K[0]
                        + (g(x - 1) + g(x + 1)) * K[1]
                        + (g(x - 2) + g(x + 2)) * K[2]
                        + (g(x - 3) + g(x + 3)) * K[3]) as u16;
                }
            }
        }
        for y in 0..h {
            let row = |i: isize| {
                let i = (y as isize + i).clamp(0, h as isize - 1) as usize;
                &tmp[i * w..][..w]
            };
            let (r0, r1, r2, r3, r4, r5, r6) = (row(-3), row(-2), row(-1), row(0), row(1), row(2), row(3));
            let o = &mut out.data[y * w..][..w];
            for x in 0..w {
                let s = r3[x] as u32 * K[0]
                    + (r2[x] as u32 + r4[x] as u32) * K[1]
                    + (r1[x] as u32 + r5[x] as u32) * K[2]
                    + (r0[x] as u32 + r6[x] as u32) * K[3];
                o[x] = ((s + 32768) >> 16) as u8;
            }
        }
    }
}

/// Factor-2 pyramid. Buffers are reused between frames.
#[derive(Clone, Default)]
pub struct Pyramid {
    pub levels: Vec<Gray>,
}

impl Pyramid {
    pub fn build(&mut self, w: usize, h: usize, gray: &[u8], n: usize) {
        self.levels.resize_with(n, Gray::default);
        let base = &mut self.levels[0];
        base.w = w;
        base.h = h;
        base.data.clear();
        base.data.extend_from_slice(&gray[..w * h]);
        for i in 1..n {
            let (a, b) = self.levels.split_at_mut(i);
            a[i - 1].half_into(&mut b[0]);
        }
    }

    pub fn from_gray(g: &Gray, n: usize) -> Self {
        let mut p = Pyramid::default();
        p.build(g.w, g.h, &g.data, n);
        p
    }
}

/// Maps a level-0 coordinate to pyramid level `l`.
#[inline(always)]
pub fn to_level(v: f32, l: usize) -> f32 {
    let s = 1.0 / (1u32 << l) as f32;
    (v + 0.5) * s - 0.5
}

#[inline(always)]
pub fn from_level(v: f32, l: usize) -> f32 {
    let s = (1u32 << l) as f32;
    (v + 0.5) * s - 0.5
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn level_mapping_roundtrip() {
        for l in 0..4 {
            assert!((from_level(to_level(37.25, l), l) - 37.25).abs() < 1e-4);
        }
    }

    #[test]
    fn blur_keeps_constant_image() {
        let g = Gray::from_raw(20, 12, vec![137; 240]);
        let mut o = Gray::default();
        g.blur7_into(&mut Vec::new(), &mut o);
        assert!(o.data.iter().all(|&v| (v as i32 - 137).abs() <= 1));
    }
}
