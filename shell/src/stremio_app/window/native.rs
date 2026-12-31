//! Handles native DPI changes, keeps the playback host fitted and focused, and erases with black.

use std::{cell::Cell, ptr};

use native_windows_gui as nwg;
use winapi::{
    shared::{
        minwindef::{LPARAM, WPARAM},
        windef::{HDC, HWND, RECT},
    },
    um::{
        wingdi::{GetStockObject, BLACK_BRUSH},
        winuser::{
            FillRect, GetClientRect, GetDpiForSystem, GetDpiForWindow, GetWindowLongW,
            SendMessageW, SetFocus, SetWindowLongW, SetWindowPos, GWL_STYLE, SWP_NOACTIVATE,
            SWP_NOZORDER, WM_APPCOMMAND, WM_DISPLAYCHANGE, WM_DPICHANGED, WM_ENDSESSION,
            WM_ERASEBKGND, WM_MOVE, WM_SETFOCUS, WS_CAPTION, WS_CLIPSIBLINGS,
        },
    },
};

use crate::stremio_app::{limits::MIN_WINDOW_SIZE, window_frame, window_settings};

pub(super) struct Hook {
    _window: Handler,
    _content: Handler,
}

impl Hook {
    pub fn new(
        window: nwg::ControlHandle,
        content: nwg::ControlHandle,
        screens_changed: impl Fn() + 'static,
    ) -> Result<Self, nwg::NwgError> {
        let content = content
            .hwnd()
            .ok_or_else(|| nwg::NwgError::control_create("Missing playback host"))?;
        let style = unsafe { GetWindowLongW(content, GWL_STYLE) };
        unsafe { SetWindowLongW(content, GWL_STYLE, style | WS_CLIPSIBLINGS as i32) };
        let content_handler = Handler(nwg::bind_raw_event_handler(
            &nwg::ControlHandle::Hwnd(content),
            0x1_5102,
            |hwnd, message, wparam, _| match message {
                WM_ERASEBKGND => {
                    erase(hwnd, wparam);
                    Some(1)
                }
                _ => None,
            },
        )?);
        let forwarding = Cell::new(false);
        let window_handler = Handler(nwg::bind_raw_event_handler(
            &window,
            0x1_5101,
            move |hwnd, message, wparam, lparam| {
                match message {
                    WM_DPICHANGED => {
                        change_dpi(hwnd, lparam);
                        return Some(0);
                    }
                    WM_DISPLAYCHANGE => screens_changed(),
                    // Windows ends the app as soon as this returns.
                    WM_ENDSESSION if wparam != 0 => window_settings::finish(),
                    WM_ERASEBKGND => {
                        erase(hwnd, wparam);
                        return Some(1);
                    }
                    WM_MOVE => {
                        unsafe { SendMessageW(content, message, wparam, lparam) };
                    }
                    WM_SETFOCUS => {
                        unsafe { SetFocus(content) };
                    }
                    WM_APPCOMMAND if !forwarding.replace(true) => {
                        let result = unsafe { SendMessageW(content, message, wparam, lparam) };
                        forwarding.set(false);
                        return Some(result);
                    }
                    _ => {}
                }
                None
            },
        )?);
        Ok(Self {
            _window: window_handler,
            _content: content_handler,
        })
    }
}

struct Handler(nwg::RawEventHandler);

impl Drop for Handler {
    fn drop(&mut self) {
        nwg::unbind_raw_event_handler(&self.0).ok();
    }
}

/// The light grey of the window class would flash before the page or the film is painted.
fn erase(window: HWND, dc: WPARAM) {
    if let Some(rect) = client(window) {
        unsafe { FillRect(dc as HDC, &rect, GetStockObject(BLACK_BRUSH as i32).cast()) };
    }
}

fn change_dpi(window: HWND, suggestion: LPARAM) {
    let style = unsafe { GetWindowLongW(window, GWL_STYLE) } as u32;
    if suggestion != 0 && style & WS_CAPTION == WS_CAPTION {
        // Windows supplies this rectangle for the duration of WM_DPICHANGED.
        let rect = unsafe { *(suggestion as *const RECT) };
        position(window, rect);
    }
}

pub(super) fn fit_content(window: nwg::ControlHandle, content: nwg::ControlHandle) {
    let (Some(window), Some(content)) = (window.hwnd(), content.hwnd()) else {
        return;
    };
    if let Some(rect) = client(window) {
        position(content, rect);
    }
}

fn client(window: HWND) -> Option<RECT> {
    let mut rect = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    (unsafe { GetClientRect(window, &mut rect) } != 0).then_some(rect)
}

fn position(window: HWND, rect: RECT) {
    unsafe {
        SetWindowPos(
            window,
            ptr::null_mut(),
            rect.left,
            rect.top,
            rect.right - rect.left,
            rect.bottom - rect.top,
            SWP_NOACTIVATE | SWP_NOZORDER,
        )
    };
}

pub(super) fn minimum(window: nwg::ControlHandle, mini: bool) -> (i32, i32) {
    let window = window.hwnd().unwrap_or(ptr::null_mut());
    let window_dpi = dpi_or_default(unsafe { GetDpiForWindow(window) });
    let system_dpi = dpi_or_default(unsafe { GetDpiForSystem() });
    let pixels = if mini {
        window_frame::mini_player_least(window)
    } else {
        window_frame::at_most_the_screen(
            window,
            (
                scale(MIN_WINDOW_SIZE.width.0, window_dpi, 96),
                scale(MIN_WINDOW_SIZE.height.0, window_dpi, 96),
            ),
        )
    };
    (
        scale(pixels.0, 96, system_dpi),
        scale(pixels.1, 96, system_dpi),
    )
}

fn dpi_or_default(dpi: u32) -> u32 {
    if dpi == 0 {
        96
    } else {
        dpi
    }
}

fn scale(value: i32, to: u32, from: u32) -> i32 {
    ((i64::from(value) * i64::from(to) + i64::from(from / 2)) / i64::from(from)) as i32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_monitor_pixels_back_to_nwg_system_units() {
        assert_eq!(scale(scale(1000, 144, 96), 96, 120), 1200);
        assert_eq!(scale(scale(600, 144, 96), 96, 120), 720);
        assert_eq!(dpi_or_default(0), 96);
    }
}
