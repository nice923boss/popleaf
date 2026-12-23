//! Frame-by-frame state machine: search, lock, track, coast, lose.

use crate::beacon::{Beacon, Sighting};
use crate::detect::{verify, Candidate, Extractor, Index, Keypoint, Match};
use crate::focal::{FocalEstimator, PRIOR_GENERIC, PRIOR_KNOWN};
use crate::image::Pyramid;
use crate::math::Rng;
use crate::pose::{pose_from_matches, Camera, Obs, Pose};
use crate::smooth::Smoother;
use crate::target::Target;
use crate::track::{PatchTracker, Tracked};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u32)]
pub enum State {
    Searching = 0,
    Tracking = 1,
    /// Briefly unmeasured (blur, a hand in front); the pose is predicted.
    Coasting = 2,
}

#[derive(Clone, Debug)]
pub struct Output {
    pub state: State,
    pub target: usize,
    pub pose: Pose,
    /// Focal length in pixels of the tracking frame.
    pub focal: f64,
    /// 0..1, share of attempted patches that agree with the pose.
    pub quality: f32,
    pub inliers: u32,
    pub focal_sigma: f64,
    /// Mean luma of the frame, 0 to 255.
    pub luma: f32,
    /// Increments on each fresh lock.
    pub lock_id: u32,
    /// The hint sticker, only while nothing is locked.
    pub beacon: Option<Sighting>,
}

/// Typical phone main camera in video mode, relative to the frame's long side.
const DEFAULT_FOCAL: f64 = 0.83;
const COAST_FRAMES: u32 = 4;
const PYRAMID_LEVELS: usize = 4;
/// Pause between full searches while a sticker is in view, in milliseconds.
/// The hint moves with the sticker, which needs quick frames.
const CALM_SEARCH: f64 = 350.0;

pub struct Engine {
    w: usize,
    h: usize,
    cam: Camera,
    pub targets: Vec<Target>,
    index: Option<Index>,
    pyr: Pyramid,
    extractor: Extractor,
    kps: Vec<Keypoint>,
    matches: Vec<Match>,
    cands: Vec<Candidate>,
    rng: Rng,
    tracker: PatchTracker,
    smoother: Smoother,
    focal: FocalEstimator,
    focal_locked: bool,
    state: State,
    cur: usize,
    misses: u32,
    last_t: f64,
    out: Output,
    raw: Option<Pose>,
    beacon: Beacon,
    searched: f64,
}

impl Engine {
    /// `focal` in pixels of the tracking frame, when known from a past session.
    pub fn new(w: usize, h: usize, focal: Option<f64>) -> Engine {
        let long = w.max(h) as f64;
        let known = focal.filter(|f| *f > 0.3 * long && *f < 3.0 * long);
        let f = known.unwrap_or(DEFAULT_FOCAL * long);
        let prior = if known.is_some() { PRIOR_KNOWN } else { PRIOR_GENERIC };
        let cam = Camera { f, cx: (w as f64 - 1.0) * 0.5, cy: (h as f64 - 1.0) * 0.5 };
        Engine {
            w,
            h,
            cam,
            targets: Vec::new(),
            index: None,
            pyr: Pyramid::default(),
            extractor: Extractor::default(),
            kps: Vec::new(),
            matches: Vec::new(),
            cands: Vec::new(),
            rng: Rng::new(42),
            tracker: PatchTracker::default(),
            smoother: Smoother::default(),
            focal: FocalEstimator::new(f, prior),
            focal_locked: false,
            state: State::Searching,
            cur: 0,
            misses: 0,
            last_t: 0.0,
            out: Output {
                state: State::Searching,
                target: 0,
                pose: Pose::IDENTITY,
                focal: f,
                quality: 0.0,
                inliers: 0,
                focal_sigma: 1.0,
                luma: 0.0,
                lock_id: 0,
                beacon: None,
            },
            raw: None,
            beacon: Beacon::default(),
            searched: f64::MIN,
        }
    }

    pub fn camera(&self) -> Camera {
        self.cam
    }

    /// Unsmoothed pose of the last frame, for diagnostics.
    pub fn raw_pose(&self) -> Option<Pose> {
        self.raw
    }

    pub fn fix_focal(&mut self, f: f64) {
        self.cam.f = f;
        self.focal = FocalEstimator::new(f, PRIOR_KNOWN);
        self.focal_locked = true;
    }

    pub fn add_target(&mut self, t: Target) -> usize {
        self.targets.push(t);
        self.index = None;
        self.targets.len() - 1
    }

    pub fn reset(&mut self) {
        self.lose();
        self.beacon.reset();
        self.out.beacon = None;
    }

    fn lose(&mut self) {
        self.state = State::Searching;
        self.misses = 0;
        self.smoother.reset();
    }

    pub fn process(&mut self, gray: &[u8], t_ms: f64) -> &Output {
        let dt = ((t_ms - self.last_t) / 1000.0).clamp(0.001, 1.0);
        self.last_t = t_ms;
        self.out.focal = self.cam.f;
        self.pyr.build(self.w, self.h, gray, PYRAMID_LEVELS);
        let top = &self.pyr.levels[PYRAMID_LEVELS - 1];
        self.out.luma =
            top.data.iter().map(|&v| v as u32).sum::<u32>() as f32 / top.data.len().max(1) as f32;
        self.raw = None;
        if self.index.is_none() {
            self.index = Some(Index::build(&self.targets));
        }
        if self.state != State::Searching {
            self.follow(dt);
        }
        if self.state == State::Searching {
            self.search(t_ms);
        }
        self.out.state = self.state;
        self.out.focal_sigma = self.focal.sigma;
        &self.out
    }

    fn follow(&mut self, dt: f64) {
        let pred = self.smoother.predict(dt);
        let wide = self.misses > 0;
        let tg = &self.targets[self.cur];
        let mut hit = self.tracker.track(&self.pyr, tg, &self.cam, &pred, wide).filter(|t| good(t, false));
        if hit.is_none() && !wide {
            hit = self.tracker.track(&self.pyr, tg, &self.cam, &pred, true).filter(|t| good(t, false));
        }
        if hit.is_none() {
            // The page moved further than the patches can reach: find it again
            // in this very frame, so a wrong pose is never shown.
            if let Some((t, tr)) = self.detect() {
                if t != self.cur {
                    if self.misses >= 1 {
                        self.lock(t, tr);
                        return;
                    }
                } else {
                    self.smoother.jump(&tr.pose, dt);
                    hit = Some(tr);
                }
            }
        }
        match hit {
            Some(tr) => self.accept(tr, dt),
            None => {
                self.misses += 1;
                self.out.quality *= 0.7;
                self.out.inliers = 0;
                if self.misses > COAST_FRAMES || out_of_view(&pred, &self.cam, self.w, self.h) {
                    self.lose();
                } else {
                    self.smoother.coast(dt);
                    self.state = State::Coasting;
                    self.out.pose = *self.smoother.pose();
                }
            }
        }
    }

    fn accept(&mut self, tr: Tracked, dt: f64) {
        self.misses = 0;
        self.state = State::Tracking;
        self.raw = Some(tr.pose);
        self.out.pose = self.smoother.update(&tr.pose, &tr.info, dt);
        self.out.target = self.cur;
        self.out.inliers = tr.inliers as u32;
        let q = tr.inliers as f32 / tr.tried.max(1) as f32;
        self.out.quality += 0.4 * (q - self.out.quality);
        if !self.focal_locked {
            self.focal.offer(&tr.pose, &tr.sample, &self.cam);
            // Glide towards the estimate. Scaling depth along with the focal
            // length keeps the page fixed on screen while perspective settles.
            let k = (self.focal.f / self.cam.f).ln();
            let step = (k * 0.12).clamp(-0.012, 0.012);
            if step.abs() > 2e-5 {
                self.cam.f *= step.exp();
                self.smoother.scale_depth(step.exp());
            }
        }
    }

    fn lock(&mut self, target: usize, tr: Tracked) {
        self.cur = target;
        self.smoother.reset();
        self.out.lock_id += 1;
        self.out.quality = tr.inliers as f32 / tr.tried.max(1) as f32;
        self.accept(tr, 1.0 / 30.0);
    }

    fn search(&mut self, t_ms: f64) {
        self.out.beacon = self.beacon.update(&self.pyr, t_ms);
        if self.out.beacon.is_some() && (0.0..CALM_SEARCH).contains(&(t_ms - self.searched)) {
            return;
        }
        self.searched = t_ms;
        if let Some((t, tr)) = self.detect() {
            self.lock(t, tr);
            self.beacon.reset();
            self.out.beacon = None;
        }
    }

    /// Full detection; a candidate counts only after patch tracking agrees.
    fn detect(&mut self) -> Option<(usize, Tracked)> {
        self.extractor.extract(&self.pyr, &mut self.kps);
        let ix = self.index.as_mut()?;
        ix.match_all(&self.targets, &self.kps, &mut self.matches);
        verify(&self.targets, &self.kps, &self.matches, &mut self.rng, &mut self.cands);
        for c in &self.cands {
            let obs: Vec<Obs> =
                c.inliers.iter().map(|(p, uv)| Obs { p: *p, uv: *uv, info: [1.0, 0.0, 1.0] }).collect();
            let Some(p0) = pose_from_matches(&c.h, &self.cam, &obs) else { continue };
            let tg = &self.targets[c.target];
            self.tracker.reset(tg);
            let first = self.tracker.track(&self.pyr, tg, &self.cam, &p0, true);
            let Some(first) = first else { continue };
            if let Some(t) =
                self.tracker.track(&self.pyr, tg, &self.cam, &first.pose, false).filter(|t| good(t, true))
            {
                return Some((c.target, t));
            }
        }
        None
    }

    pub fn last_candidates(&self) -> &[Candidate] {
        &self.cands
    }

    pub fn last_counts(&self) -> (usize, usize) {
        (self.kps.len(), self.matches.len())
    }
}

/// Accepts a registration as genuine. A new lock needs stronger evidence.
fn good(t: &Tracked, fresh: bool) -> bool {
    let share = t.inliers as f32 / t.tried.max(1) as f32;
    let (min_n, min_share, min_cov) = if fresh { (16, 0.22, 0.25) } else { (12, 0.10, 0.12) };
    t.inliers >= min_n && share >= min_share && t.coverage >= min_cov && t.rms < 2.5 && t.pose.tilt() < 1.48
}

fn out_of_view(p: &Pose, cam: &Camera, w: usize, h: usize) -> bool {
    match p.project(cam, &[0.0, 0.0, 0.0]) {
        Some([u, v]) => {
            let m = cam.f / p.t[2] * 0.45;
            u < -m || v < -m || u > w as f64 + m || v > h as f64 + m
        }
        None => true,
    }
}
