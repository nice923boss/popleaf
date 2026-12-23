//! Plain C ABI around the package checks: the same code the server runs, for
//! the command line tool and the workbench page in the author kit.
//!
//! Files go in with `put` (or `unzip`), every call leaves its answer in one
//! result buffer that stays valid until the next call.

use popleaf_package::{clean_path, compile, from_files, ignored, read_zip, write_zip, Compiled, Files, Issue, MANIFEST};
use serde_json::{json, Value};
use std::cell::RefCell;

#[derive(Default)]
struct Desk {
    files: Files,
    compiled: Vec<Compiled>,
    out: Vec<u8>,
}

thread_local! {
    static DESK: RefCell<Desk> = RefCell::default();
}

fn answer(f: impl FnOnce(&mut Desk) -> Vec<u8>) -> usize {
    DESK.with_borrow_mut(|d| {
        d.out = f(d);
        d.out.len()
    })
}

fn text(v: Value) -> Vec<u8> {
    v.to_string().into_bytes()
}

fn issues(e: Vec<Issue>) -> Vec<u8> {
    text(json!({ "issues": e }))
}

/// Takes back a buffer from `alloc`.
unsafe fn take(ptr: *mut u8, n: usize) -> Vec<u8> {
    Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, n)).into_vec()
}

#[no_mangle]
pub extern "C" fn alloc(n: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; n].into_boxed_slice()).cast()
}

#[no_mangle]
pub extern "C" fn out() -> *const u8 {
    DESK.with_borrow(|d| d.out.as_ptr())
}

#[no_mangle]
pub extern "C" fn clear() {
    DESK.with_borrow_mut(|d| *d = Desk::default());
}

/// Adds one file. 1 when it belongs to the package, 0 when it is a working
/// file that stays behind, -1 when the path is not allowed.
///
/// # Safety
/// Both buffers must come from `alloc` with these lengths and be used only once.
#[no_mangle]
pub unsafe extern "C" fn put(path: *mut u8, path_len: usize, data: *mut u8, data_len: usize) -> i32 {
    let (path, data) = (take(path, path_len), take(data, data_len));
    let Some(path) = String::from_utf8(path).ok().and_then(|p| clean_path(&p)) else { return -1 };
    if ignored(&path) {
        return 0;
    }
    DESK.with_borrow_mut(|d| d.files.insert(path, data));
    1
}

/// Replaces the files with those of a zip. Answers with their paths, or `{issues}`.
///
/// # Safety
/// As for `put`.
#[no_mangle]
pub unsafe extern "C" fn unzip(ptr: *mut u8, n: usize) -> usize {
    let data = take(ptr, n);
    answer(|d| match read_zip(&data) {
        Ok(p) => {
            d.files = p.files;
            text(json!({ "files": d.files.keys().collect::<Vec<_>>() }))
        }
        Err(e) => issues(e),
    })
}

/// The contents of one file.
///
/// # Safety
/// As for `put`.
#[no_mangle]
pub unsafe extern "C" fn read(path: *mut u8, n: usize) -> usize {
    let path = String::from_utf8(take(path, n)).unwrap_or_default();
    answer(|d| d.files.get(&path).cloned().unwrap_or_default())
}

/// `{manifest}` with every default filled in, or `{issues}`. Quick: looks at no picture.
#[no_mangle]
pub extern "C" fn manifest() -> usize {
    answer(|d| match from_files(d.files.clone()) {
        Err(e) => issues(e),
        Ok(p) => text(json!({ "manifest": p.manifest })),
    })
}

/// `{manifest, report, aspects}`, or `{issues}` when there is nothing to check yet.
#[no_mangle]
pub extern "C" fn check() -> usize {
    answer(|d| match from_files(d.files.clone()) {
        Err(e) => issues(e),
        Ok(p) => {
            let (report, compiled) = p.inspect();
            d.compiled = compiled;
            let aspects: Vec<_> = d.compiled.iter().map(|c| c.aspect).collect();
            text(json!({ "manifest": p.manifest, "report": report, "aspects": aspects }))
        }
    })
}

/// What the scanner needs to recognise the i-th picture of the last `check`.
#[no_mangle]
pub extern "C" fn target(i: usize) -> usize {
    answer(|d| d.compiled.get(i).map(|c| c.plf.clone()).unwrap_or_default())
}

/// The `.popleaf` file. Empty without a manifest.
#[no_mangle]
pub extern "C" fn pack() -> usize {
    answer(|d| if d.files.contains_key(MANIFEST) { write_zip(&d.files) } else { Vec::new() })
}

/// `{report}` of a single picture, or `{issues}`.
///
/// # Safety
/// As for `put`.
#[no_mangle]
pub unsafe extern "C" fn rate(ptr: *mut u8, n: usize) -> usize {
    let data = take(ptr, n);
    answer(|_| match compile("image", &data) {
        Ok(c) => text(json!({ "report": c.report })),
        Err(m) => issues(vec![Issue { at: "image".into(), message: m }]),
    })
}
