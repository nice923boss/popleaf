//! FAST-9 corner detection with Harris ranking, plus Shi-Tomasi scoring for
//! picking trackable reference points.

use crate::image::Gray;

#[derive(Clone, Copy, Debug)]
pub struct Corner {
    pub x: u16,
    pub y: u16,
    pub score: f32,
}

/// Bresenham circle of radius 3, clockwise from the top.
const CIRCLE: [(i32, i32); 16] = [
    (0, -3), (1, -3), (2, -2), (3, -1), (3, 0), (3, 1), (2, 2), (1, 3),
    (0, 3), (-1, 3), (-2, 2), (-3, 1), (-3, 0), (-3, -1), (-2, -2), (-1, -3),
];

/// `true` when the 16-bit ring contains nine contiguous set bits.
#[inline(always)]
fn arc9(m: u32) -> bool {
    let m = m | (m << 16);
    let a = m & (m >> 1);
    let b = a & (a >> 2);
    let c = b & (b >> 4);
    c & (m >> 8) & 0xFFFF != 0
}

#[derive(Default, Clone)]
pub struct FastDetector {
    raw: Vec<(u16, u16)>,
    score: Vec<i32>,
    stamp_w: usize,
}

impl FastDetector {
    /// Detects corners at least `border` pixels from the edge. The output is
    /// non-max suppressed and carries Harris scores.
    pub fn detect(&mut self, img: &Gray, border: usize, thr: u8, out: &mut Vec<Corner>) {
        out.clear();
        self.raw.clear();
        let (w, h) = (img.w, img.h);
        let border = border.max(4);
        if w <= 2 * border + 1 || h <= 2 * border + 1 {
            return;
        }
        let off: [isize; 16] =
            std::array::from_fn(|i| CIRCLE[i].1 as isize * w as isize + CIRCLE[i].0 as isize);
        let d = &img.data[..];
        for y in border..h - border {
            fast_row(d, y * w, border, w - border, w, &off, thr, y as u16, &mut self.raw);
        }
        // Score map on demand, only at raw corners.
        if self.stamp_w != w || self.score.len() != w * h {
            self.score.clear();
            self.score.resize(w * h, 0);
            self.stamp_w = w;
        }
        for &(x, y) in &self.raw {
            let i = y as usize * w + x as usize;
            let c = d[i] as i32;
            let (mut hi, mut lo) = (0i32, 0i32);
            for o in off {
                let v = d[(i as isize + o) as usize] as i32 - c;
                hi += (v - thr as i32).max(0);
                lo += (-v - thr as i32).max(0);
            }
            self.score[i] = hi.max(lo) + 1;
        }
        for &(x, y) in &self.raw {
            let i = y as usize * w + x as usize;
            let s = self.score[i];
            let sc = &self.score;
            let keep = s >= sc[i - 1]
                && s > sc[i + 1]
                && s >= sc[i - w - 1]
                && s >= sc[i - w]
                && s >= sc[i - w + 1]
                && s > sc[i + w - 1]
                && s > sc[i + w]
                && s > sc[i + w + 1];
            if keep {
                out.push(Corner { x, y, score: harris(img, x as usize, y as usize) });
            }
        }
        for &(x, y) in &self.raw {
            self.score[y as usize * w + x as usize] = 0;
        }
    }
}

#[allow(clippy::too_many_arguments)]
#[inline]
fn fast_row(
    d: &[u8], row: usize, x0: usize, x1: usize, w: usize, off: &[isize; 16], thr: u8, y: u16,
    out: &mut Vec<(u16, u16)>,
) {
    let mut x = x0;
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    {
        use core::arch::wasm32::*;
        let t = u8x16_splat(thr);
        while x + 16 <= x1 {
            // SAFETY: the 3 pixel ring stays inside the image because the
            // caller keeps a border of at least 4 pixels.
            let mask = unsafe {
                let p = d.as_ptr().add(row + x);
                let c = v128_load(p as *const v128);
                let hi = u8x16_add_sat(c, t);
                let lo = u8x16_sub_sat(c, t);
                let n = v128_load(p.sub(3 * w) as *const v128);
                let s = v128_load(p.add(3 * w) as *const v128);
                let e = v128_load(p.add(3) as *const v128);
                let o = v128_load(p.sub(3) as *const v128);
                // An arc of nine always covers two neighbouring compass points.
                let nb = u8x16_gt(n, hi);
                let sb = u8x16_gt(s, hi);
                let eb = u8x16_gt(e, hi);
                let ob = u8x16_gt(o, hi);
                let nd = u8x16_lt(n, lo);
                let sd = u8x16_lt(s, lo);
                let ed = u8x16_lt(e, lo);
                let od = u8x16_lt(o, lo);
                let b = v128_and(v128_or(nb, sb), v128_or(eb, ob));
                let k = v128_and(v128_or(nd, sd), v128_or(ed, od));
                u8x16_bitmask(v128_or(b, k))
            };
            let mut m = mask;
            while m != 0 {
                let k = m.trailing_zeros() as usize;
                m &= m - 1;
                if is_corner(d, row + x + k, off, thr) {
                    out.push(((x + k) as u16, y));
                }
            }
            x += 16;
        }
    }
    while x < x1 {
        let i = row + x;
        let c = d[i] as i32;
        let (hi, lo) = (c + thr as i32, c - thr as i32);
        let n = d[i - 3 * w] as i32;
        let s = d[i + 3 * w] as i32;
        let e = d[i + 3] as i32;
        let o = d[i - 3] as i32;
        let b = (n > hi || s > hi) && (e > hi || o > hi);
        let k = (n < lo || s < lo) && (e < lo || o < lo);
        if (b || k) && is_corner(d, i, off, thr) {
            out.push((x as u16, y));
        }
        x += 1;
    }
}

#[inline]
fn is_corner(d: &[u8], i: usize, off: &[isize; 16], thr: u8) -> bool {
    let c = d[i] as i32;
    let (hi, lo) = (c + thr as i32, c - thr as i32);
    let (mut mb, mut md) = (0u32, 0u32);
    for (k, o) in off.iter().enumerate() {
        let v = d[(i as isize + o) as usize] as i32;
        mb |= ((v > hi) as u32) << k;
        md |= ((v < lo) as u32) << k;
    }
    arc9(mb) || arc9(md)
}

/// Structure tensor over a (2r+1)^2 window, using central differences.
#[inline]
pub fn structure_tensor(img: &Gray, x: usize, y: usize, r: usize) -> (f32, f32, f32) {
    let w = img.w;
    let (mut a, mut b, mut c) = (0i64, 0i64, 0i64);
    for yy in y - r..=y + r {
        let row = yy * w;
        for xx in x - r..=x + r {
            let i = row + xx;
            let gx = img.data[i + 1] as i32 - img.data[i - 1] as i32;
            let gy = img.data[i + w] as i32 - img.data[i - w] as i32;
            a += (gx * gx) as i64;
            b += (gx * gy) as i64;
            c += (gy * gy) as i64;
        }
    }
    let n = 1.0 / ((2 * r + 1) * (2 * r + 1)) as f32;
    (a as f32 * n, b as f32 * n, c as f32 * n)
}

#[inline]
fn harris(img: &Gray, x: usize, y: usize) -> f32 {
    if x < 4 || y < 4 || x + 4 >= img.w || y + 4 >= img.h {
        return 0.0;
    }
    let (a, b, c) = structure_tensor(img, x, y, 3);
    a * c - b * b - 0.04 * (a + c) * (a + c)
}

/// Smaller eigenvalue of the structure tensor: high means well localised in
/// both directions.
#[inline]
pub fn min_eigen(img: &Gray, x: usize, y: usize, r: usize) -> f32 {
    let (a, b, c) = structure_tensor(img, x, y, r);
    let m = 0.5 * (a + c);
    m - (0.25 * (a - c) * (a - c) + b * b).sqrt()
}

/// Keeps up to `n` corners spread over a grid, strongest first within cells.
pub fn distribute(c: &mut Vec<Corner>, w: usize, h: usize, n: usize) {
    if c.len() <= n {
        c.sort_by(|a, b| b.score.total_cmp(&a.score));
        return;
    }
    let cell = ((w * h) as f32 / (n as f32 * 0.5)).sqrt().max(8.0);
    let gw = (w as f32 / cell).ceil() as usize;
    let gh = (h as f32 / cell).ceil() as usize;
    c.sort_by(|a, b| b.score.total_cmp(&a.score));
    let mut rank = vec![0u16; gw * gh];
    let mut keyed: Vec<(u16, u32)> = c
        .iter()
        .enumerate()
        .map(|(i, k)| {
            let g = (k.y as f32 / cell) as usize * gw + (k.x as f32 / cell) as usize;
            rank[g] += 1;
            (rank[g], i as u32)
        })
        .collect();
    keyed.sort();
    let out: Vec<Corner> = keyed[..n].iter().map(|&(_, i)| c[i as usize]).collect();
    *c = out;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arc_logic_matches_bruteforce() {
        for m in 0..65536u32 {
            let brute = (0..16).any(|s| (0..9).all(|k| m >> ((s + k) % 16) & 1 == 1));
            assert_eq!(arc9(m), brute, "{m:016b}");
        }
    }

    #[test]
    fn finds_square_corners() {
        let mut g = Gray::from_raw(64, 64, vec![40; 4096]);
        for y in 20..44 {
            for x in 20..44 {
                g.data[y * 64 + x] = 200;
            }
        }
        let mut out = Vec::new();
        FastDetector::default().detect(&g, 8, 20, &mut out);
        for (cx, cy) in [(20, 20), (43, 20), (20, 43), (43, 43)] {
            assert!(
                out.iter().any(|c| (c.x as i32 - cx).abs() <= 2 && (c.y as i32 - cy).abs() <= 2),
                "missing corner {cx},{cy}: {out:?}"
            );
        }
    }
}
