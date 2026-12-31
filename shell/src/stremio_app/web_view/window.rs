//! Binds the native window, its wake-up notice, and the controller's client bounds.

use std::{
    cell::Cell,
    io, ptr,
    rc::{Rc, Weak},
};

use native_windows_gui as nwg;
use webview2::{Controller, Result};
use webview2_sys::MoveFocusReason;
use winapi::{
    shared::{
        minwindef::{LPARAM, UINT, WPARAM},
        windef::{HWND, RECT},
    },
    um::{
        commctrl::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        winuser::{GetClientRect, WM_APPCOMMAND, WM_MOVE, WM_NCDESTROY, WM_SETFOCUS, WM_SIZE},
    },
};

use super::{bridge, keys, mail::Relay, report, State};

pub(super) struct Host {
    _relay: Relay,
    _hook: Box<Hook>,
    notice: nwg::Notice,
}

impl Host {
    pub(super) fn new(
        parent: nwg::ControlHandle,
        outgoing: flume::Receiver<String>,
        state: &Rc<State>,
    ) -> std::result::Result<Self, nwg::NwgError> {
        let notice = nwg::Notice::create(parent)?;
        if !notice.valid() {
            return Err(nwg::NwgError::control_create(
                "The web view parent window is unavailable",
            ));
        }
        let hook = Hook::attach(parent, Rc::downgrade(state))?;
        let relay =
            Relay::start(outgoing, state.outgoing.clone(), notice.sender()).map_err(|error| {
                nwg::NwgError::control_create(format!("Cannot start web view mail: {error}"))
            })?;
        Ok(Self {
            _relay: relay,
            _hook: hook,
            notice,
        })
    }

    pub(super) fn is_notice(&self, handle: nwg::ControlHandle) -> bool {
        self.notice.handle.notice() == handle.notice()
    }
}

pub(super) fn fit(controller: &Controller, hwnd: HWND) -> Result<()> {
    let mut bounds = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    if unsafe { GetClientRect(hwnd, &mut bounds) } == 0 {
        return Err(io::Error::last_os_error().into());
    }
    controller.put_bounds(bounds)
}

struct Hook {
    window: Cell<HWND>,
    state: Weak<State>,
}

impl Hook {
    fn attach(
        parent: nwg::ControlHandle,
        state: Weak<State>,
    ) -> std::result::Result<Box<Self>, nwg::NwgError> {
        let hwnd = parent
            .hwnd()
            .ok_or_else(|| nwg::NwgError::control_create("The web view needs a parent window"))?;
        let hook = Box::new(Self {
            window: Cell::new(ptr::null_mut()),
            state,
        });
        let address = hook.address();
        if unsafe { SetWindowSubclass(hwnd, Some(window_message), address, address) } == 0 {
            return Err(nwg::NwgError::events_binding(
                "Cannot bind the web view window events",
            ));
        }
        hook.window.set(hwnd);
        Ok(hook)
    }

    fn address(&self) -> usize {
        self as *const Self as usize
    }

    fn detach(&self) {
        let hwnd = self.window.replace(ptr::null_mut());
        if !hwnd.is_null() {
            unsafe { RemoveWindowSubclass(hwnd, Some(window_message), self.address()) };
        }
    }
}

impl Drop for Hook {
    fn drop(&mut self) {
        self.detach();
    }
}

unsafe extern "system" fn window_message(
    hwnd: HWND,
    message: UINT,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    data: usize,
) -> LPARAM {
    // Copy the state out before running any operation that can dispatch another window message.
    let state = {
        let hook = unsafe { &*(data as *const Hook) };
        if message == WM_NCDESTROY {
            hook.detach();
        }
        hook.state.upgrade()
    };
    if let Some(state) = state {
        if handle_message(&state, hwnd, message, lparam) {
            return 1;
        }
    }
    unsafe { DefSubclassProc(hwnd, message, wparam, lparam) }
}

fn handle_message(state: &State, hwnd: HWND, message: UINT, lparam: LPARAM) -> bool {
    match message {
        WM_NCDESTROY => state.close(),
        WM_APPCOMMAND => {
            if let Some(key) = keys::app_command(lparam) {
                state.send(bridge::media_key(key));
                return true;
            }
        }
        WM_SETFOCUS | WM_SIZE | WM_MOVE => {
            if let Some(browser) = state.browser() {
                let controller = &browser.controller;
                match message {
                    WM_SETFOCUS => report(
                        "focus the web view",
                        controller.move_focus(MoveFocusReason::Programmatic),
                    ),
                    WM_SIZE => report("fit the web view to the window", fit(controller, hwnd)),
                    _ => report(
                        "notify the web view of a move",
                        controller.notify_parent_window_position_changed(),
                    ),
                }
            }
        }
        _ => {}
    }
    false
}
