//! Plain C ABI around the tracking engine for a single-threaded web worker.
//!
//! JavaScript owns no pointers into Rust objects other than the frame buffer
//! and the result buffer; both stay valid until the next `init`.

use popleaf_tracker::{Engine, Target};
use std::cell::RefCell;

/// state, target, quality, inliers, focal, focal sigma, luma, lock id,
/// rotation (row major, 9), translation (3), then the hint sticker: score (0 when
/// there is none), x, y, radius in frame pixels, turn in radians.
const OUT: usize = 25;

struct Session {
    engine: Engine,
    frame: Vec<u8>,
    out: [f32; OUT],
}

thread_local! {
    static SESSION: RefCell<Option<Session>> = const { RefCell::new(None) };
}

/// Reserves `n` bytes for a target file. Pass the pointer to `add_target`.
#[no_mangle]
pub extern "C" fn alloc(n: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; n].into_boxed_slice()).cast()
}

/// Starts a session and returns the frame buffer (`w * h` bytes of luma).
/// `focal` is in pixels of the tracking frame; 0 means unknown.
#[no_mangle]
pub extern "C" fn init(w: usize, h: usize, focal: f64) -> *mut u8 {
    let engine = Engine::new(w, h, (focal > 0.0).then_some(focal));
    SESSION.with_borrow_mut(|s| {
        let s = s.insert(Session { engine, frame: vec![0; w * h], out: [0.0; OUT] });
        s.frame.as_mut_ptr()
    })
}

/// Takes ownership of a buffer from `alloc` and registers the target in it.
/// Returns its index, or -1 when the data is not a valid target.
///
/// # Safety
/// `ptr` and `n` must come from one `alloc` call and be used only once.
#[no_mangle]
pub unsafe extern "C" fn add_target(ptr: *mut u8, n: usize) -> i32 {
    let data = Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, n));
    SESSION.with_borrow_mut(|s| match (s, Target::from_bytes(&data)) {
        (Some(s), Some(t)) => s.engine.add_target(t) as i32,
        _ => -1,
    })
}

/// Tracks the current frame buffer and returns the result buffer.
#[no_mangle]
pub extern "C" fn process(t_ms: f64) -> *const f32 {
    SESSION.with_borrow_mut(|s| {
        let Some(s) = s else { return std::ptr::null() };
        let o = s.engine.process(&s.frame, t_ms);
        s.out[..8].copy_from_slice(&[
            o.state as u32 as f32,
            o.target as f32,
            o.quality,
            o.inliers as f32,
            o.focal as f32,
            o.focal_sigma as f32,
            o.luma,
            o.lock_id as f32,
        ]);
        for i in 0..9 {
            s.out[8 + i] = o.pose.r[i] as f32;
        }
        for i in 0..3 {
            s.out[17 + i] = o.pose.t[i] as f32;
        }
        let b = o.beacon.unwrap_or_default();
        s.out[20..].copy_from_slice(&[b.score, b.x, b.y, b.radius, b.angle]);
        s.out.as_ptr()
    })
}

/// Drops the current lock and searches again.
#[no_mangle]
pub extern "C" fn reset() {
    SESSION.with_borrow_mut(|s| {
        if let Some(s) = s {
            s.engine.reset();
        }
    });
}
