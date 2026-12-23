//! Finds the hint sticker: a round badge with a light ring between two dark
//! areas. It works on far fewer pixels than the pictures need, so visitors get a
//! hint from a few steps away. Runs beside the engine and never takes its lock.

use crate::beacon_art::{ANGLES, DISC, MARK, OUTER_SHARE, RADII, RING};
use crate::image::{Gray, Pyramid};

/// Correlation with the mark that counts as the sticker.
const MATCH: f32 = 0.62;
/// Correlation that needs one look less to be believed.
const CLEAR: f32 = 0.8;
/// Share of directions, in percent, that must show dark, light, dark.
const CLEAN: usize = 80;
/// Smallest outer radius of the light ring in pixels.
const MIN_RADIUS: f32 = 5.0;
/// Flattest view of the circle: width against length.
const MIN_SLANT: f32 = 0.32;
/// Level, half the window and the lead over the mean that makes a pixel light.
/// Small windows separate the thin ring of a far sticker, large ones span a near one.
const PASSES: [(usize, usize, u32); 5] = [(0, 9, 6), (0, 6, 2), (0, 9, 16), (1, 14, 6), (2, 22, 6)];
/// How long the sticker stays believed without being seen, in milliseconds.
const KEEP: f64 = 700.0;
/// Looks further apart than this do not support each other.
const LINK: f64 = 1200.0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Sighting {
    /// Middle of the sticker in frame pixels.
    pub x: f32,
    pub y: f32,
    /// Radius of the whole sticker in frame pixels, along its longer axis.
    pub radius: f32,
    /// Clockwise turn of the mark in radians.
    pub angle: f32,
    pub score: f32,
}

/// Light pixels that touch each other, summed up as they are found.
#[derive(Clone, Copy, Default)]
struct Blob {
    parent: u32,
    area: f32,
    sx: f64,
    sy: f64,
    sxx: f64,
    syy: f64,
    sxy: f64,
    x0: u16,
    x1: u16,
    y0: u16,
    y1: u16,
}

impl Blob {
    /// A run of light pixels from `a` to `b`, both included.
    fn run(id: u32, a: usize, b: usize, y: usize) -> Self {
        let (n, a_, b_, y_) = ((b - a + 1) as f64, a as f64, b as f64, y as f64);
        let sx = (a_ + b_) * n / 2.0;
        let squares = |v: f64| v * (v + 1.0) * (2.0 * v + 1.0) / 6.0;
        let sxx = squares(b_) - if a == 0 { 0.0 } else { squares(a_ - 1.0) };
        Self {
            parent: id,
            area: n as f32,
            sx,
            sy: y_ * n,
            sxx,
            syy: y_ * y_ * n,
            sxy: sx * y_,
            x0: a as u16,
            x1: b as u16,
            y0: y as u16,
            y1: y as u16,
        }
    }

    fn join(&mut self, o: &Blob) {
        self.area += o.area;
        self.sx += o.sx;
        self.sy += o.sy;
        self.sxx += o.sxx;
        self.syy += o.syy;
        self.sxy += o.sxy;
        self.x0 = self.x0.min(o.x0);
        self.x1 = self.x1.max(o.x1);
        self.y0 = self.y0.min(o.y0);
        self.y1 = self.y1.max(o.y1);
    }
}

#[derive(Clone, Copy)]
struct Run {
    a: u16,
    b: u16,
    id: u32,
}

/// Maps the unit circle, the outer edge of the light ring, into the frame.
#[derive(Clone, Copy)]
struct Ellipse {
    x: f32,
    y: f32,
    m: [f32; 3],
    long: f32,
}

pub struct Finder {
    sums: Vec<u32>,
    blobs: Vec<Blob>,
    before: Vec<Run>,
    now: Vec<Run>,
    mark: Vec<f32>,
    weight: Vec<f32>,
    turns: Vec<(f32, f32)>,
    lucky: Option<usize>,
    turn: usize,
}

impl Default for Finder {
    fn default() -> Self {
        Self::new()
    }
}

impl Finder {
    pub fn new() -> Self {
        // Outer rows cover more of the disc, so they count for more.
        let weight: Vec<f32> = (0..RADII).map(|i| (i + 1) as f32).collect();
        let total: f32 = weight.iter().sum::<f32>() * ANGLES as f32;
        let mean = MARK.iter().zip(&weight).map(|(r, w)| r.iter().map(|&v| v as f32).sum::<f32>() * w).sum::<f32>() / total;
        let var = MARK.iter().zip(&weight).map(|(r, w)| r.iter().map(|&v| (v as f32 - mean).powi(2)).sum::<f32>() * w).sum::<f32>();
        let mark = MARK.iter().flat_map(|r| r.iter().map(|&v| (v as f32 - mean) / var.sqrt())).collect();
        let turns = (0..ANGLES).map(|i| (i as f32 / ANGLES as f32 * std::f32::consts::TAU).sin_cos()).collect();
        Self { sums: Vec::new(), blobs: Vec::new(), before: Vec::new(), now: Vec::new(), mark, weight, turns, lucky: None, turn: 0 }
    }

    /// The best sticker in the frame, looking in every way there is.
    pub fn find(&mut self, pyr: &Pyramid) -> Option<Sighting> {
        self.look_for(pyr, &[0, 1, 2, 3, 4])
    }

    /// For video: spreads the slow passes over several frames and starts with the
    /// one that worked last.
    fn find_next(&mut self, pyr: &Pyramid) -> Option<Sighting> {
        if let Some(seen) = self.lucky.and_then(|i| self.look_for(pyr, &[i])) {
            return Some(seen);
        }
        self.turn += 1;
        self.look_for(pyr, &[[0, 1, 0, 2][self.turn % 4], 3, 4])
    }

    fn look_for(&mut self, pyr: &Pyramid, passes: &[usize]) -> Option<Sighting> {
        let mut best: Option<Sighting> = None;
        for &pass in passes {
            let (level, half, bias) = PASSES[pass];
            let Some(img) = pyr.levels.get(level) else { continue };
            self.gather(img, half, bias);
            for i in 0..self.blobs.len() {
                if self.blobs[i].parent as usize != i {
                    continue;
                }
                let Some(e) = ellipse(&self.blobs[i]) else { continue };
                let Some((score, angle)) = self.compare(img, &e) else { continue };
                if score < MATCH || best.is_some_and(|b| b.score >= score) {
                    continue;
                }
                self.lucky = Some(pass);
                let up = (1u32 << level) as f32;
                best = Some(Sighting {
                    x: (e.x + 0.5) * up - 0.5,
                    y: (e.y + 0.5) * up - 0.5,
                    radius: e.long * up / RING / (2.0 * OUTER_SHARE),
                    angle,
                    score,
                });
            }
            if best.is_some_and(|b| b.score > CLEAR) {
                break;
            }
        }
        best
    }

    /// Splits the frame into what is lighter than its surroundings and collects the pieces.
    fn gather(&mut self, img: &Gray, half: usize, bias: u32) {
        let (w, h) = (img.w, img.h);
        let stride = w + 1;
        self.sums.clear();
        self.sums.resize(stride * (h + 1), 0);
        for y in 0..h {
            let mut row = 0u32;
            let (above, below) = self.sums.split_at_mut((y + 1) * stride);
            let above = &above[y * stride..];
            for (x, &v) in img.data[y * w..(y + 1) * w].iter().enumerate() {
                row += v as u32;
                below[x + 1] = above[x + 1] + row;
            }
        }
        self.blobs.clear();
        self.before.clear();
        for y in 0..h {
            let (y0, y1) = (y.saturating_sub(half), (y + half + 1).min(h));
            let (top, bottom) = (&self.sums[y0 * stride..(y0 + 1) * stride], &self.sums[y1 * stride..(y1 + 1) * stride]);
            let row = &img.data[y * w..(y + 1) * w];
            self.now.clear();
            let mut start = usize::MAX;
            for x in 0..=w {
                let light = x < w && {
                    let (x0, x1) = (x.saturating_sub(half), (x + half + 1).min(w));
                    let sum = (bottom[x1] - bottom[x0]) - (top[x1] - top[x0]);
                    (row[x] as u32) * ((x1 - x0) * (y1 - y0)) as u32 > sum + bias * ((x1 - x0) * (y1 - y0)) as u32
                };
                if light && start == usize::MAX {
                    start = x;
                } else if !light && start != usize::MAX {
                    let id = self.blobs.len() as u32;
                    self.blobs.push(Blob::run(id, start, x - 1, y));
                    self.now.push(Run { a: start as u16, b: (x - 1) as u16, id });
                    start = usize::MAX;
                }
            }
            let mut i = 0;
            for r in &self.now {
                while i < self.before.len() && self.before[i].b < r.a {
                    i += 1;
                }
                let mut j = i;
                while j < self.before.len() && self.before[j].a <= r.b {
                    unite(&mut self.blobs, self.before[j].id, r.id);
                    j += 1;
                }
            }
            std::mem::swap(&mut self.before, &mut self.now);
        }
    }

    /// Brightness at `r` outer ring radii from the middle, in direction `k`.
    fn look(&self, img: &Gray, e: &Ellipse, r: f32, k: usize) -> Option<f32> {
        let (s, c) = self.turns[k];
        let (u, v) = (r * s, -r * c);
        let (x, y) = (e.x + e.m[0] * u + e.m[1] * v, e.y + e.m[1] * u + e.m[2] * v);
        img.contains(x, y, 1.0).then(|| img.sample(x, y))
    }

    /// Finds both edges of the light ring along every direction. The outline of a
    /// blob is rough, and a sticker seen at a slant from close by is no exact ellipse.
    fn fit(&self, img: &Gray, rough: &Ellipse) -> Option<(Ellipse, [f32; ANGLES], [f32; ANGLES])> {
        const STEPS: usize = 40;
        const REACH: f32 = 1.5;
        let radius = |i: f32| i / (STEPS - 1) as f32 * REACH;
        let mut e = *rough;
        let mut inside = [DISC / RING; ANGLES];
        let mut outside = [1.0; ANGLES];
        for round in 0..2 {
            let (mut near, mut far) = ([f32::NAN; ANGLES], [f32::NAN; ANGLES]);
            for k in 0..ANGLES {
                let mut line = [f32::NAN; STEPS];
                for (i, v) in line.iter_mut().enumerate().skip(STEPS / 5) {
                    *v = self.look(img, &e, radius(i as f32), k).unwrap_or(f32::NAN);
                }
                let index = |r: f32| (r / REACH * (STEPS - 1) as f32) as usize;
                let middle = (inside[k] + outside[k]) / 2.0;
                let top = (index(middle - 0.13)..=index(middle + 0.13)).filter(|&i| !line[i].is_nan()).max_by(|&a, &b| line[a].total_cmp(&line[b]));
                let Some(top) = top else { continue };
                let edge = |mut path: Box<dyn Iterator<Item = usize>>| -> f32 {
                    // The first dip that is deep enough, then the crossing before it.
                    let mut low = line[top];
                    let mut lowest = top;
                    for i in path.by_ref() {
                        if line[i].is_nan() || line[i] > low + 0.35 * (line[top] - low) + 2.0 {
                            break;
                        }
                        if line[i] < low {
                            (low, lowest) = (line[i], i);
                        }
                    }
                    if line[top] - low < 8.0 {
                        return f32::NAN;
                    }
                    let half = (line[top] + low) / 2.0;
                    let step: isize = if lowest > top { 1 } else { -1 };
                    let mut i = top;
                    while line[i.wrapping_add_signed(step)] > half {
                        i = i.wrapping_add_signed(step);
                    }
                    let next = line[i.wrapping_add_signed(step)];
                    radius(i as f32 + step as f32 * (line[i] - half) / (line[i] - next).max(1e-3))
                };
                far[k] = edge(Box::new(top + 1..STEPS));
                near[k] = edge(Box::new((STEPS / 5..top).rev()));
            }
            let (a, b) = (self.wave(&near)?, self.wave(&far)?);
            for (k, (s, c)) in self.turns.iter().enumerate() {
                let (s2, c2) = (2.0 * s * c, c * c - s * s);
                let on = |w: &[f32; 5]| w[0] + w[1] * s + w[2] * c + w[3] * s2 + w[4] * c2;
                (inside[k], outside[k]) = (on(&a), on(&b));
                if !(0.35..1.1).contains(&inside[k]) || !(0.6..1.45).contains(&outside[k]) || outside[k] < inside[k] * 1.08 {
                    return None;
                }
            }
            if round == 0 {
                // Move to the middle of the disc and measure again from there.
                let (u, v) = (a[1], -a[2]);
                e = Ellipse { x: e.x + e.m[0] * u + e.m[1] * v, y: e.y + e.m[1] * u + e.m[2] * v, ..e };
            }
        }
        Some((e, inside, outside))
    }

    /// Smooth closed curve through measured radii: constant, shift and stretch.
    fn wave(&self, r: &[f32; ANGLES]) -> Option<[f32; 5]> {
        let mut w = [0f32; 5];
        let mut limit = f32::MAX;
        for _ in 0..3 {
            let mut m = [[0f32; 6]; 5];
            let mut n = 0;
            for (k, &(s, c)) in self.turns.iter().enumerate() {
                let row = [1.0, s, c, 2.0 * s * c, c * c - s * s];
                let off = r[k] - (0..5).map(|i| row[i] * w[i]).sum::<f32>();
                if off.is_nan() || off.abs() > limit {
                    continue;
                }
                n += 1;
                for i in 0..5 {
                    (0..5).for_each(|j| m[i][j] += row[i] * row[j]);
                    m[i][5] += row[i] * r[k];
                }
            }
            if n < ANGLES * 6 / 10 {
                return None;
            }
            w = solve(m)?;
            limit = if limit == f32::MAX { 0.12 } else { 0.07 };
        }
        Some(w)
    }

    /// How well the inside of the ring matches the mark, and by how much it is turned.
    fn compare(&self, img: &Gray, rough: &Ellipse) -> Option<(f32, f32)> {
        let (e, inside, outside) = self.fit(img, rough)?;
        let at = |r: f32, k: usize| self.look(img, &e, r, k);
        let mut rings = [[0f32; 3]; ANGLES];
        let mut sum = [0f32; 3];
        for (k, ring) in rings.iter_mut().enumerate() {
            let (a, b) = (inside[k], outside[k]);
            *ring = [at(b * (1.0 / RING + 1.0) / 2.0, k)?, at((a + b) / 2.0, k)?, at(a * 0.93, k)?];
            (0..3).for_each(|i| sum[i] += ring[i] / ANGLES as f32);
        }
        let depth = sum[1] - sum[0].max(sum[2]);
        if depth < 9.0 {
            return None;
        }
        let clean = rings.iter().filter(|r| r[1] - r[0] > 0.3 * depth && r[1] - r[2] > 0.3 * depth).count();
        if clean * 100 < ANGLES * CLEAN {
            return None;
        }
        let mut seen = [0f32; RADII * ANGLES];
        let (mut mean, mut total) = (0.0, 0.0);
        for i in 0..RADII {
            let r = (i + 1) as f32 / RADII as f32 * 0.94;
            for k in 0..ANGLES {
                let v = at(r * inside[k], k)?;
                seen[i * ANGLES + k] = v;
                mean += v * self.weight[i];
            }
            total += self.weight[i] * ANGLES as f32;
        }
        mean /= total;
        let var: f32 = seen.iter().enumerate().map(|(j, v)| (v - mean).powi(2) * self.weight[j / ANGLES]).sum();
        // The mark is lighter than its ground. A plain disc has nothing to compare.
        if (var / total).sqrt() < 0.12 * depth {
            return None;
        }
        let mut best = (-1.0f32, 0usize);
        for turn in 0..ANGLES {
            let mut dot = 0.0;
            for i in 0..RADII {
                let (m, s) = (&self.mark[i * ANGLES..(i + 1) * ANGLES], &seen[i * ANGLES..(i + 1) * ANGLES]);
                let head: f32 = m[..ANGLES - turn].iter().zip(&s[turn..]).map(|(a, b)| a * (b - mean)).sum();
                let tail: f32 = m[ANGLES - turn..].iter().zip(&s[..turn]).map(|(a, b)| a * (b - mean)).sum();
                dot += (head + tail) * self.weight[i];
            }
            if dot > best.0 {
                best = (dot, turn);
            }
        }
        Some((best.0 / var.sqrt(), best.1 as f32 / ANGLES as f32 * std::f32::consts::TAU))
    }
}

/// Gaussian elimination with pivoting.
fn solve(mut m: [[f32; 6]; 5]) -> Option<[f32; 5]> {
    for i in 0..5 {
        let p = (i..5).max_by(|&a, &b| m[a][i].abs().total_cmp(&m[b][i].abs()))?;
        m.swap(i, p);
        if m[i][i].abs() < 1e-3 {
            return None;
        }
        for j in 0..5 {
            if j != i {
                let f = m[j][i] / m[i][i];
                (i..6).for_each(|k| m[j][k] -= f * m[i][k]);
            }
        }
    }
    Some(std::array::from_fn(|i| m[i][5] / m[i][i]))
}

fn unite(blobs: &mut [Blob], a: u32, b: u32) {
    let root = |blobs: &mut [Blob], mut i: u32| {
        while blobs[i as usize].parent != i {
            let up = blobs[i as usize].parent;
            blobs[i as usize].parent = blobs[up as usize].parent;
            i = blobs[i as usize].parent;
        }
        i as usize
    };
    let (a, b) = (root(blobs, a), root(blobs, b));
    if a == b {
        return;
    }
    let (keep, drop) = (a.min(b), a.max(b));
    let gone = blobs[drop];
    blobs[keep].join(&gone);
    blobs[drop].parent = keep as u32;
}

/// The ring a blob would be, or nothing when its spread, area and box disagree.
fn ellipse(b: &Blob) -> Option<Ellipse> {
    let (bw, bh) = ((b.x1 - b.x0 + 1) as f32, (b.y1 - b.y0 + 1) as f32);
    let longer = bw.max(bh);
    if longer < 2.0 * MIN_RADIUS || bw.min(bh) < 2.0 * MIN_RADIUS * MIN_SLANT || b.area < 12.0 {
        return None;
    }
    let n = b.area as f64;
    let (x, y) = (b.sx / n, b.sy / n);
    // Each pixel is a square, which adds 1/12 to the spread.
    let (cxx, cyy, cxy) = ((b.sxx / n - x * x + 1.0 / 12.0) as f32, (b.syy / n - y * y + 1.0 / 12.0) as f32, (b.sxy / n - x * y) as f32);
    let k = DISC / RING;
    let f = 4.0 / (1.0 + k * k);
    let (hx, hy) = ((f * cxx).sqrt(), (f * cyy).sqrt());
    if (hx - bw / 2.0).abs() > 1.2 + 0.13 * hx || (hy - bh / 2.0).abs() > 1.2 + 0.13 * hy {
        return None;
    }
    let det = cxx * cyy - cxy * cxy;
    let half = (cxx + cyy) / 2.0;
    let apart = (half * half - det).max(0.0).sqrt();
    let (long, short) = ((f * (half + apart)).sqrt(), (f * (half - apart)).max(0.0).sqrt());
    if long < MIN_RADIUS || short < MIN_SLANT * long {
        return None;
    }
    let share = b.area / (std::f32::consts::PI * long * short * (1.0 - k * k));
    if !(0.55..1.5).contains(&share) {
        return None;
    }
    // Symmetric square root of the spread.
    let s = (det * f * f).sqrt();
    let t = (f * (cxx + cyy) + 2.0 * s).sqrt();
    Some(Ellipse { x: x as f32, y: y as f32, m: [(f * cxx + s) / t, f * cxy / t, (f * cyy + s) / t], long })
}

/// Believes a sticker after a few looks and forgets it soon after it is gone.
#[derive(Default)]
pub struct Beacon {
    finder: Finder,
    looks: Vec<(f64, Sighting)>,
    shown: Option<(f64, Sighting)>,
}

impl Beacon {
    pub fn reset(&mut self) {
        self.looks.clear();
        self.shown = None;
    }

    /// Call for every frame while no picture is locked.
    pub fn update(&mut self, pyr: &Pyramid, t: f64) -> Option<Sighting> {
        let seen = self.finder.find_next(pyr);
        self.believe(seen, t)
    }

    fn believe(&mut self, seen: Option<Sighting>, t: f64) -> Option<Sighting> {
        self.looks.retain(|(at, _)| t - at < LINK && t >= *at);
        if let Some(s) = seen {
            let near = |o: &Sighting| (o.x - s.x).hypot(o.y - s.y) < 60.0 + 3.0 * s.radius && (0.5..2.0).contains(&(o.radius / s.radius));
            let support = self.looks.iter().filter(|(_, o)| near(o)).count() + 1;
            self.looks.push((t, s));
            let known = self.shown.is_some_and(|(_, o)| near(&o));
            if known || support >= if s.score > CLEAR { 2 } else { 3 } {
                self.shown = Some((t, s));
            }
        }
        self.shown = self.shown.filter(|(at, _)| t - at < KEEP);
        self.shown.map(|(_, s)| s)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Draws the sticker with its middle at (cx, cy), turned and seen at a slant.
    fn draw(w: usize, h: usize, cx: f32, cy: f32, radius: f32, angle: f32, slant: f32) -> Gray {
        let unit = radius * 2.0 * OUTER_SHARE;
        let shade = |x: f32, y: f32| {
            let (dx, dy) = ((x - cx) / unit, (y - cy) / unit / slant);
            let r = dx.hypot(dy);
            let a = (dx.atan2(-dy) - angle).rem_euclid(std::f32::consts::TAU);
            match r {
                r if r < DISC => {
                    let i = ((r / (DISC * 0.94) * RADII as f32) - 1.0).round().clamp(0.0, RADII as f32 - 1.0) as usize;
                    MARK[i][(a / std::f32::consts::TAU * ANGLES as f32).round() as usize % ANGLES] as f32
                }
                r if r < RING => 246.0,
                r if r < 1.0 => 70.0,
                r if r < 0.5 / OUTER_SHARE => 250.0,
                _ => 130.0 + 20.0 * ((x * 0.05).sin() + (y * 0.07).cos()),
            }
        };
        let mut data = Vec::with_capacity(w * h);
        for y in 0..h {
            for x in 0..w {
                let v: f32 = (0..16).map(|i| shade(x as f32 - 0.375 + (i % 4) as f32 * 0.25, y as f32 - 0.375 + (i / 4) as f32 * 0.25)).sum();
                data.push((v / 16.0) as u8);
            }
        }
        Gray::from_raw(w, h, data)
    }

    fn look(img: Gray) -> Option<Sighting> {
        Finder::new().find(&Pyramid::from_gray(&img, 4))
    }

    #[test]
    fn finds_the_sticker_near_far_and_turned() {
        for (radius, angle, slant) in [(12.0, 0.4, 1.0), (20.0, 2.0, 0.7), (45.0, 5.5, 0.5), (110.0, 3.1, 0.9), (190.0, 0.0, 1.0)] {
            let s = look(draw(640, 480, 300.0, 230.0, radius, angle, slant)).unwrap_or_else(|| panic!("radius {radius} was missed"));
            assert!((s.x - 300.0).hypot(s.y - 230.0) < 0.06 * radius + 0.8, "{s:?}");
            assert!((s.radius / radius - 1.0).abs() < 0.12, "{radius}: {s:?}");
            if slant > 0.85 {
                let off = (s.angle - angle + std::f32::consts::PI).rem_euclid(std::f32::consts::TAU) - std::f32::consts::PI;
                assert!(off.abs() < 0.2, "{angle}: {s:?}");
            }
        }
    }

    #[test]
    fn other_round_things_are_not_the_sticker() {
        // Rings with a plain, a striped and a dotted middle.
        for kind in 0..3 {
            let data = (0..480 * 640)
                .map(|i| {
                    let (dx, dy) = ((i % 640) as f32 - 320.0, (i / 640) as f32 - 240.0);
                    match dx.hypot(dy) / 60.0 {
                        r if r < DISC => match kind {
                            0 => 70,
                            1 => 70 + 170 * ((dy as i32 / 8) & 1) as u8,
                            _ => if dx.hypot(dy) < 14.0 { 240 } else { 70 },
                        },
                        r if r < RING => 246,
                        r if r < 1.0 => 70,
                        _ => 140,
                    }
                })
                .collect();
            assert_eq!(look(Gray::from_raw(640, 480, data)), None, "middle {kind}");
        }
    }

    #[test]
    fn needs_more_than_one_look_and_forgets() {
        let mut b = Beacon::default();
        let s = Sighting { x: 100.0, y: 100.0, radius: 20.0, angle: 0.0, score: 0.7 };
        assert_eq!(b.believe(Some(s), 0.0), None);
        assert_eq!(b.believe(Some(s), 100.0), None);
        assert_eq!(b.believe(Some(s), 200.0), Some(s));
        assert_eq!(b.believe(None, 500.0), Some(s));
        assert_eq!(b.believe(None, 1000.0), None);
        assert_eq!(b.believe(Some(Sighting { x: 600.0, ..s }), 1001.0), None);
    }
}
