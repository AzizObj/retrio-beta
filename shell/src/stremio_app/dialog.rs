//! The small windows with a question, in the language of the app. Windows itself names the buttons.

use crate::stremio_app::{about::APP_NAME, texts};
use std::ptr;
use winapi::{
    shared::{minwindef::UINT, windef::HWND},
    um::winuser::{
        MessageBoxW, IDOK, IDRETRY, MB_ICONERROR, MB_ICONQUESTION, MB_OK, MB_OKCANCEL,
        MB_RETRYCANCEL, MB_RIGHT, MB_RTLREADING, MB_SETFOREGROUND,
    },
};

/// Something failed. True when the person wants to try again.
pub fn retry(owner: Option<HWND>, message: &str) -> bool {
    show(owner, message, MB_RETRYCANCEL | MB_ICONERROR) == IDRETRY
}

/// True when the person agrees.
pub fn agree(message: &str) -> bool {
    show(None, message, MB_OKCANCEL | MB_ICONQUESTION) == IDOK
}

pub fn error(owner: Option<HWND>, message: &str) {
    show(owner, message, MB_OK | MB_ICONERROR);
}

fn show(owner: Option<HWND>, message: &str, kind: UINT) -> i32 {
    let wide = |text: &str| text.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
    let direction = if texts::arabic() {
        MB_RTLREADING | MB_RIGHT
    } else {
        0
    };
    let (message, title) = (wide(message), wide(APP_NAME));
    unsafe {
        MessageBoxW(
            owner.unwrap_or(ptr::null_mut()),
            message.as_ptr(),
            title.as_ptr(),
            kind | direction | MB_SETFOREGROUND,
        )
    }
}
