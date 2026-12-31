//! Reads the nearest Windows monitor's height and current advanced colour mode.

use std::{
    convert::TryFrom,
    mem::{size_of, MaybeUninit},
    ptr,
};

use winapi::{
    shared::winerror::ERROR_INSUFFICIENT_BUFFER,
    um::{
        wingdi::{
            DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME, DISPLAYCONFIG_DEVICE_INFO_HEADER,
            DISPLAYCONFIG_MODE_INFO, DISPLAYCONFIG_PATH_INFO, DISPLAYCONFIG_SOURCE_DEVICE_NAME,
            QDC_ONLY_ACTIVE_PATHS,
        },
        winuser::{GetMonitorInfoW, MonitorFromWindow, MONITORINFOEXW, MONITOR_DEFAULTTONEAREST},
    },
};

const GET_ADVANCED_COLOR_INFO_2: u32 = 15;
/// What Windows knew before its version 11 24H2.
const GET_ADVANCED_COLOR_INFO: u32 = 9;

#[repr(C)]
struct AdvancedColorInfo {
    header: DISPLAYCONFIG_DEVICE_INFO_HEADER,
    flags: u32,
    color_encoding: u32,
    bits_per_color_channel: u32,
    active_color_mode: u32,
}

#[repr(C)]
struct OlderColorInfo {
    header: DISPLAYCONFIG_DEVICE_INFO_HEADER,
    flags: u32,
    color_encoding: u32,
    bits_per_color_channel: u32,
}

#[link(name = "user32")]
extern "system" {
    fn GetDisplayConfigBufferSizes(flags: u32, paths: *mut u32, modes: *mut u32) -> i32;
    fn QueryDisplayConfig(
        flags: u32,
        path_count: *mut u32,
        paths: *mut DISPLAYCONFIG_PATH_INFO,
        mode_count: *mut u32,
        modes: *mut DISPLAYCONFIG_MODE_INFO,
        topology: *mut u32,
    ) -> i32;
    fn DisplayConfigGetDeviceInfo(header: *mut DISPLAYCONFIG_DEVICE_INFO_HEADER) -> i32;
}

pub(super) struct Monitor {
    pub hdr: Option<bool>,
    pub height: Option<u32>,
}

pub(super) fn nearest(window: isize) -> Option<Monitor> {
    if window == 0 {
        return None;
    }
    let monitor = unsafe { MonitorFromWindow(window as _, MONITOR_DEFAULTTONEAREST) };
    if monitor.is_null() {
        return None;
    }
    let mut info = MONITORINFOEXW {
        cbSize: size_of::<MONITORINFOEXW>() as u32,
        ..unsafe { std::mem::zeroed() }
    };
    if unsafe { GetMonitorInfoW(monitor, (&mut info as *mut MONITORINFOEXW).cast()) } == 0 {
        return None;
    }
    let height = u32::try_from(info.rcMonitor.bottom - info.rcMonitor.top)
        .ok()
        .filter(|&height| height > 0);
    let hdr = active_paths().and_then(|paths| {
        paths
            .iter()
            .filter(|path| source_matches(path, &info.szDevice))
            .find_map(active_hdr)
    });
    Some(Monitor { height, hdr })
}

fn active_paths() -> Option<Vec<DISPLAYCONFIG_PATH_INFO>> {
    for _ in 0..3 {
        let (mut path_count, mut mode_count) = (0, 0);
        let flags = QDC_ONLY_ACTIVE_PATHS;
        if unsafe { GetDisplayConfigBufferSizes(flags, &mut path_count, &mut mode_count) } != 0 {
            return None;
        }
        let mut paths = Vec::<DISPLAYCONFIG_PATH_INFO>::with_capacity(path_count as usize);
        let mut modes =
            Vec::<MaybeUninit<DISPLAYCONFIG_MODE_INFO>>::with_capacity(mode_count as usize);
        let result = unsafe {
            QueryDisplayConfig(
                flags,
                &mut path_count,
                paths.as_mut_ptr(),
                &mut mode_count,
                modes.as_mut_ptr().cast(),
                ptr::null_mut(),
            )
        };
        if result == 0 {
            unsafe { paths.set_len(path_count as usize) };
            return Some(paths);
        }
        if result != ERROR_INSUFFICIENT_BUFFER as i32 {
            return None;
        }
    }
    None
}

fn source_matches(path: &DISPLAYCONFIG_PATH_INFO, device: &[u16]) -> bool {
    let source = path.sourceInfo;
    let mut name = DISPLAYCONFIG_SOURCE_DEVICE_NAME {
        header: DISPLAYCONFIG_DEVICE_INFO_HEADER {
            _type: DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
            size: size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32,
            adapterId: source.adapterId,
            id: source.id,
        },
        viewGdiDeviceName: [0; 32],
    };
    (unsafe { DisplayConfigGetDeviceInfo(&mut name.header) }) == 0
        && name.viewGdiDeviceName.split(|&c| c == 0).next() == device.split(|&c| c == 0).next()
}

fn active_hdr(path: &DISPLAYCONFIG_PATH_INFO) -> Option<bool> {
    let target = path.targetInfo;
    let mut info = AdvancedColorInfo {
        header: DISPLAYCONFIG_DEVICE_INFO_HEADER {
            _type: GET_ADVANCED_COLOR_INFO_2,
            size: size_of::<AdvancedColorInfo>() as u32,
            adapterId: target.adapterId,
            id: target.id,
        },
        flags: 0,
        color_encoding: 0,
        bits_per_color_channel: 0,
        active_color_mode: 0,
    };
    if unsafe { DisplayConfigGetDeviceInfo(&mut info.header) } == 0 {
        return Some(info.active_color_mode == 2);
    }
    let mut older = OlderColorInfo {
        header: DISPLAYCONFIG_DEVICE_INFO_HEADER {
            _type: GET_ADVANCED_COLOR_INFO,
            size: size_of::<OlderColorInfo>() as u32,
            adapterId: target.adapterId,
            id: target.id,
        },
        flags: 0,
        color_encoding: 0,
        bits_per_color_channel: 0,
    };
    (unsafe { DisplayConfigGetDeviceInfo(&mut older.header) } == 0)
        .then_some(is_older_hdr(older.flags))
}

/// The second bit tells that more than the usual colors are on, and the third that they are only wide and not bright.
fn is_older_hdr(flags: u32) -> bool {
    flags & 0b110 == 0b010
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_older_windows_tells_bright_from_wide() {
        for (flags, is_hdr) in [
            (0, false),
            (1, false),
            (0b0011, true),
            (0b0111, false),
            (0b1001, false),
        ] {
            assert_eq!(is_older_hdr(flags), is_hdr, "{flags:b}");
        }
        // The header, and what comes after it, as Windows wants them.
        assert_eq!(size_of::<OlderColorInfo>(), 32);
        assert_eq!(size_of::<AdvancedColorInfo>(), 36);
    }
}
