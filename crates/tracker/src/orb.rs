//! Rotation-steered binary descriptors (256 bit).

use crate::image::Gray;
use crate::pattern::PATTERN;

pub type Desc = [u64; 4];

/// Descriptors sample up to this distance from the keypoint.
pub const PATCH_R: usize = 16;

#[inline(always)]
pub fn hamming(a: &Desc, b: &Desc) -> u32 {
    (a[0] ^ b[0]).count_ones()
        + (a[1] ^ b[1]).count_ones()
        + (a[2] ^ b[2]).count_ones()
        + (a[3] ^ b[3]).count_ones()
}

/// Half-width of each row of a radius-15 disc.
const UMAX: [i32; 16] = [15, 15, 15, 15, 14, 14, 14, 13, 13, 12, 11, 10, 9, 8, 6, 3];

/// Intensity-centroid orientation in radians.
pub fn orientation(img: &Gray, x: usize, y: usize) -> f32 {
    let w = img.w as isize;
    let c = (y * img.w + x) as isize;
    let d = &img.data;
    let (mut m10, mut m01) = (0i32, 0i32);
    for u in -UMAX[0]..=UMAX[0] {
        m10 += u * d[(c + u as isize) as usize] as i32;
    }
    for v in 1..=15i32 {
        let um = UMAX[v as usize];
        let up = c - v as isize * w;
        let dn = c + v as isize * w;
        let lo = &d[(dn - um as isize) as usize..=(dn + um as isize) as usize];
        let hi = &d[(up - um as isize) as usize..=(up + um as isize) as usize];
        let mut s = 0i32;
        for (k, (&p, &m)) in lo.iter().zip(hi).enumerate() {
            let (p, m) = (p as i32, m as i32);
            s += p - m;
            m10 += (k as i32 - um) * (p + m);
        }
        m01 += v * s;
    }
    (m01 as f32).atan2(m10 as f32)
}

/// Describes a keypoint on the blurred image.
#[inline]
pub fn describe(blur: &Gray, x: usize, y: usize, angle: f32) -> Desc {
    let (s, c) = angle.sin_cos();
    let w = blur.w as i32;
    let base = (y * blur.w + x) as i32;
    let d = &blur.data[..];
    let mut out = [0u64; 4];
    let px = |a: i8, b: i8| -> u8 {
        let (a, b) = (a as f32, b as f32);
        let xx = (a * c - b * s + 64.5) as i32 - 64;
        let yy = (a * s + b * c + 64.5) as i32 - 64;
        d[(base + yy * w + xx) as usize]
    };
    for (i, o) in out.iter_mut().enumerate() {
        let mut bits = 0u64;
        for (k, p) in PATTERN[i * 64..(i + 1) * 64].iter().enumerate() {
            bits |= ((px(p[0], p[1]) < px(p[2], p[3])) as u64) << k;
        }
        *o = bits;
    }
    out
}
