//! Ties the lifetimes of child processes to Windows job objects.

use once_cell::sync::OnceCell;
use std::{
    io,
    mem::{size_of, zeroed},
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    process::Child,
    ptr::{null, null_mut},
};
use winapi::um::{
    jobapi2::{AssignProcessToJobObject, CreateJobObjectW, SetInformationJobObject},
    processthreadsapi::GetCurrentProcess,
    winnt::{
        JobObjectExtendedLimitInformation, HANDLE, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_BREAKAWAY_OK, JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    },
};

pub struct ChildJob {
    _job: OwnedHandle,
}

impl ChildJob {
    pub fn assign(child: &Child) -> io::Result<Self> {
        assign(child.as_raw_handle().cast(), 0).map(|job| Self { _job: job })
    }
}

pub fn protect_shell() -> io::Result<()> {
    static JOB: OnceCell<OwnedHandle> = OnceCell::new();

    // Windows closes this handle when the process exits, including after a crash.
    JOB.get_or_try_init(|| {
        assign(
            unsafe { GetCurrentProcess() },
            JOB_OBJECT_LIMIT_BREAKAWAY_OK | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION,
        )
    })?;
    Ok(())
}

fn assign(process: HANDLE, flags: u32) -> io::Result<OwnedHandle> {
    let handle = unsafe { CreateJobObjectW(null_mut(), null()) };
    if handle.is_null() {
        return Err(io::Error::last_os_error());
    }
    let job = unsafe { OwnedHandle::from_raw_handle(handle.cast()) };

    let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { zeroed() };
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | flags;
    let configured = unsafe {
        SetInformationJobObject(
            handle,
            JobObjectExtendedLimitInformation,
            (&mut limits as *mut JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        )
    };
    if configured == 0 || unsafe { AssignProcessToJobObject(handle, process) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(job)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{os::windows::process::CommandExt, process::Command, time::Duration};
    use winapi::{
        shared::winerror::WAIT_TIMEOUT,
        um::{
            synchapi::WaitForSingleObject,
            winbase::{CREATE_NO_WINDOW, CREATE_SUSPENDED, WAIT_OBJECT_0},
        },
    };

    #[test]
    fn dropping_job_ends_child() {
        // Suspending timeout keeps the test independent of the runner's console input.
        let mut child = Command::new("timeout.exe")
            .args(["/t", "60", "/nobreak"])
            .creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED)
            .spawn()
            .expect("start timeout");
        let handle = child.as_raw_handle().cast();
        let before = unsafe { WaitForSingleObject(handle, 0) };
        let job = ChildJob::assign(&child);
        let assigned = job.is_ok();
        drop(job);
        let after =
            unsafe { WaitForSingleObject(handle, Duration::from_secs(2).as_millis() as u32) };
        if after != WAIT_OBJECT_0 {
            let _ = child.kill();
        }
        child.wait().expect("reap timeout");
        assert_eq!(before, WAIT_TIMEOUT);
        assert!(assigned);
        assert_eq!(after, WAIT_OBJECT_0);
    }
}
