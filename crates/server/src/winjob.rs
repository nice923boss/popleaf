//! Child processes die with this program.
//!
//! One job per process with JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: when the app
//! exits, even by being killed, Windows ends every child assigned to the job.
//! Only children spawned here are assigned; other cloudflared processes on the
//! machine are never touched.
use std::process::Child;

#[cfg(windows)]
mod imp {
    use std::os::windows::io::AsRawHandle;
    use std::process::Child;
    use std::sync::OnceLock;

    use windows_sys::Win32::Foundation::HANDLE;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    /// Kept as an integer because HANDLE is not Sync. Never closed: closing it
    /// is what ends the children.
    static JOB: OnceLock<Option<isize>> = OnceLock::new();

    fn job() -> Option<HANDLE> {
        let h = JOB.get_or_init(|| unsafe {
            let h = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if h.is_null() {
                return None;
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok = SetInformationJobObject(
                h,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            (ok != 0).then_some(h as isize)
        });
        h.map(|v| v as HANDLE)
    }

    pub fn bind(child: &Child) -> bool {
        job().is_some_and(|j| unsafe { AssignProcessToJobObject(j, child.as_raw_handle() as HANDLE) } != 0)
    }
}

/// Ties `child` to this process. Returns false when Windows refuses.
pub fn bind(child: &Child) -> bool {
    #[cfg(windows)]
    let ok = imp::bind(child);
    #[cfg(not(windows))]
    let ok = false;
    if !ok {
        log::warn!("could not bind child {} to the job object", child.id());
    }
    ok
}
