//! Manages the window's placement, frame, and full-screen and mini-player modes.

#![allow(
    clippy::not_unsafe_ptr_arg_deref,
    reason = "HWND arguments are opaque handles validated by Windows"
)]

use std::{io, mem::size_of, ptr::null_mut};

use winapi::{
    shared::{
        minwindef::DWORD,
        windef::{HWND, RECT},
    },
    um::{
        dwmapi::DwmSetWindowAttribute,
        winuser::{
            AdjustWindowRectExForDpi, GetDpiForWindow, GetForegroundWindow, GetMenu,
            GetMonitorInfoW, GetWindowLongW, GetWindowPlacement, GetWindowRect, IsIconic,
            IsWindowVisible, IsZoomed, MonitorFromRect, MonitorFromWindow, SetForegroundWindow,
            SetWindowLongW, SetWindowPlacement, SetWindowPos, GWL_EXSTYLE, GWL_STYLE, HWND_BOTTOM,
            HWND_NOTOPMOST, HWND_TOPMOST, MONITORINFO, MONITOR_DEFAULTTONEAREST,
            MONITOR_DEFAULTTONULL, MONITOR_DEFAULTTOPRIMARY, SWP_FRAMECHANGED, SWP_NOACTIVATE,
            SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, SW_HIDE, SW_SHOWNOACTIVATE, WINDOWPLACEMENT,
            WS_CAPTION, WS_EX_CLIENTEDGE, WS_EX_DLGMODALFRAME, WS_EX_STATICEDGE, WS_EX_TOPMOST,
            WS_EX_WINDOWEDGE, WS_MAXIMIZE, WS_MAXIMIZEBOX, WS_MINIMIZE, WS_THICKFRAME, WS_VISIBLE,
        },
    },
};

use super::limits::MIN_FLOATING_SIZE;

const FRAME: DWORD = WS_CAPTION | WS_THICKFRAME;
const EDGES: DWORD = WS_EX_DLGMODALFRAME | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_STATICEDGE;
const LIVE_STYLE: DWORD = WS_VISIBLE | WS_MAXIMIZE | WS_MINIMIZE;

struct Saved {
    placement: WINDOWPLACEMENT,
    bounds: RECT,
    on_top: bool,
}

impl Saved {
    fn new(window: HWND) -> Option<Self> {
        Some(Self {
            placement: placement(window)?,
            bounds: bounds(window)?,
            on_top: is_on_top(window),
        })
    }

    fn restore(&self, window: HWND) {
        let visible = visible(window);
        let mut placement = self.placement;
        if !visible {
            placement.showCmd = SW_HIDE as u32;
        }
        place(window, &placement);
        if !visible {
            // SW_HIDE applies the normal placement without showing the old maximized window.
            update_style(
                window,
                GWL_STYLE,
                WS_MAXIMIZE | WS_MINIMIZE,
                match self.placement.showCmd as i32 {
                    winapi::um::winuser::SW_SHOWMAXIMIZED => WS_MAXIMIZE,
                    winapi::um::winuser::SW_SHOWMINIMIZED => WS_MINIMIZE,
                    _ => 0,
                },
            );
        }
        // Windows maximizes on the monitor of the normal placement. Move the maximized
        // window back to its saved bounds without changing its normal placement.
        // When that monitor is gone, Windows has found another place already.
        let bounds = (!visible || !is_minimized(window))
            .then_some(self.bounds)
            .filter(on_a_monitor);
        position(window, self.on_top, bounds, true);
    }
}

struct FullScreen {
    saved: Saved,
    style: DWORD,
    extended: DWORD,
}

struct MiniPlayer {
    saved: Saved,
    maximize: DWORD,
}

#[derive(Default)]
pub struct WindowFrame {
    full: Option<FullScreen>,
    mini: Option<MiniPlayer>,
    last_mini: Option<WINDOWPLACEMENT>,
}

impl WindowFrame {
    pub fn is_full_screen(&self) -> bool {
        self.full.is_some()
    }

    pub fn is_mini_player(&self) -> bool {
        self.mini.is_some()
    }

    pub fn state(&self, window: HWND) -> u32 {
        let active = !window.is_null() && (unsafe { GetForegroundWindow() }) == window;
        u32::from(is_minimized(window))
            | u32::from(maximized(window)) << 1
            | u32::from(self.is_full_screen()) << 2
            | u32::from(active) << 3
    }

    pub fn set_full_screen(&mut self, window: HWND, on: bool) {
        if on == self.is_full_screen() || self.is_mini_player() {
            return;
        }
        if on {
            let Some(screen) = monitor(window, MONITOR_DEFAULTTONEAREST) else {
                return;
            };
            let Some(saved) = Saved::new(window) else {
                return;
            };
            let full = FullScreen {
                saved,
                style: style(window, GWL_STYLE),
                extended: style(window, GWL_EXSTYLE),
            };
            show_normal(window, full.saved.placement);
            update_style(window, GWL_STYLE, FRAME, 0);
            update_style(window, GWL_EXSTYLE, EDGES, 0);
            position(window, false, Some(screen.rcMonitor), true);
            self.full = Some(full);
        } else if let Some(full) = self.full.take() {
            update_style(window, GWL_STYLE, !LIVE_STYLE, full.style & !LIVE_STYLE);
            update_style(
                window,
                GWL_EXSTYLE,
                !WS_EX_TOPMOST,
                full.extended & !WS_EX_TOPMOST,
            );
            full.saved.restore(window);
        }
    }

    /// A monitor came, went or changed its size.
    pub fn screens_changed(&self, window: HWND) {
        if !self.is_full_screen() {
            return;
        }
        if let Some(screen) = monitor(window, MONITOR_DEFAULTTONEAREST) {
            position(window, false, Some(screen.rcMonitor), true);
        }
    }

    pub fn set_mini_player(&mut self, window: HWND, on: bool) {
        if on == self.is_mini_player() || self.is_full_screen() {
            return;
        }
        if on {
            self.enter_mini(window);
        } else if let Some(mini) = self.mini.take() {
            if !is_minimized(window) && !maximized(window) {
                if let Some(placement) = placement(window) {
                    self.last_mini = Some(placement);
                }
            }
            update_style(window, GWL_STYLE, WS_MAXIMIZEBOX, mini.maximize);
            mini.saved.restore(window);
        }
    }

    fn enter_mini(&mut self, window: HWND) {
        if !visible(window) {
            return;
        }
        let Some(saved) = Saved::new(window) else {
            return;
        };
        let work = if self.last_mini.is_none() {
            let Some(screen) = monitor(window, MONITOR_DEFAULTTONEAREST) else {
                return;
            };
            Some(screen.rcWork)
        } else {
            None
        };
        let maximize = style(window, GWL_STYLE) & WS_MAXIMIZEBOX;
        update_style(window, GWL_STYLE, WS_MAXIMIZEBOX, 0);
        let bounds = if let Some(work) = work {
            show_normal(window, saved.placement);
            Some(mini_bounds(work, mini_player_least(window)))
        } else {
            if let Some(placement) = self.last_mini {
                show_normal(window, placement);
            }
            None
        };
        position(window, true, bounds, true);
        self.mini = Some(MiniPlayer { saved, maximize });
    }

    pub fn toggle_on_top(&mut self, window: HWND) {
        let on = !is_on_top(window);
        position(window, on, None, false);
        if let Some(full) = &mut self.full {
            full.saved.on_top = is_on_top(window);
        }
    }
}

pub fn is_on_top(window: HWND) -> bool {
    style(window, GWL_EXSTYLE) & WS_EX_TOPMOST != 0
}

pub fn is_minimized(window: HWND) -> bool {
    unsafe { IsIconic(window) != 0 }
}

pub fn center(window: HWND, least: (i32, i32)) {
    let Some(screen) = monitor(null_mut(), MONITOR_DEFAULTTOPRIMARY) else {
        return;
    };
    let rect = screen.rcMonitor;
    let (width, height) = (rect.right - rect.left, rect.bottom - rect.top);
    let preferred = width.min(height) * 70 / 100;
    let (w, h) = ((preferred * 16 / 9).max(least.0), preferred.max(least.1));
    let (left, top) = (rect.left + (width - w) / 2, rect.top + (height - h) / 2);
    position(
        window,
        false,
        Some(RECT {
            left,
            top,
            right: left + w,
            bottom: top + h,
        }),
        false,
    );
}

pub fn place(window: HWND, placement: &WINDOWPLACEMENT) {
    let mut placement = *placement;
    placement.length = size_of::<WINDOWPLACEMENT>() as u32;
    report(
        unsafe { SetWindowPlacement(window, &placement) } != 0,
        "restore the window placement",
    );
}

pub fn paint_title_bar(window: HWND) {
    let black: DWORD = 0;
    for attribute in [35, 36] {
        unsafe {
            DwmSetWindowAttribute(
                window,
                attribute,
                (&black as *const DWORD).cast(),
                size_of::<DWORD>() as u32,
            )
        };
    }
}

pub fn bring_to_front(window: HWND) {
    unsafe { SetForegroundWindow(window) };
}

/// A small laptop with large letters has less room than the least size of the window, and it has to fit all the same.
pub fn at_most_the_screen(window: HWND, least: (i32, i32)) -> (i32, i32) {
    monitor(window, MONITOR_DEFAULTTONEAREST).map_or(least, |screen| within(least, screen.rcWork))
}

fn within(size: (i32, i32), work: RECT) -> (i32, i32) {
    (
        size.0.min(work.right - work.left),
        size.1.min(work.bottom - work.top),
    )
}

pub fn mini_player_least(window: HWND) -> (i32, i32) {
    let dpi = match unsafe { GetDpiForWindow(window) } {
        0 => 96,
        dpi => dpi,
    };
    let scale = |size| ((i64::from(size) * i64::from(dpi) + 48) / 96) as i32;
    let mut rect = RECT {
        left: 0,
        top: 0,
        right: scale(MIN_FLOATING_SIZE.width.0),
        bottom: scale(MIN_FLOATING_SIZE.height.0),
    };
    let menu = !unsafe { GetMenu(window) }.is_null();
    if report(
        unsafe {
            AdjustWindowRectExForDpi(
                &mut rect,
                style(window, GWL_STYLE),
                menu.into(),
                style(window, GWL_EXSTYLE),
                dpi,
            )
        } != 0,
        "adjust the mini-player size",
    ) {
        (rect.right - rect.left, rect.bottom - rect.top)
    } else {
        (
            scale(MIN_FLOATING_SIZE.width.0),
            scale(MIN_FLOATING_SIZE.height.0),
        )
    }
}

fn visible(window: HWND) -> bool {
    unsafe { IsWindowVisible(window) != 0 }
}

fn maximized(window: HWND) -> bool {
    unsafe { IsZoomed(window) != 0 }
}

fn style(window: HWND, index: i32) -> DWORD {
    unsafe { GetWindowLongW(window, index) as DWORD }
}

fn update_style(window: HWND, index: i32, clear: DWORD, add: DWORD) {
    let old = style(window, index);
    let new = (old & !clear) | add;
    if old != new {
        unsafe { SetWindowLongW(window, index, new as i32) };
        report(style(window, index) == new, "change the window style");
    }
}

fn on_a_monitor(bounds: &RECT) -> bool {
    !unsafe { MonitorFromRect(bounds, MONITOR_DEFAULTTONULL) }.is_null()
}

fn monitor(window: HWND, default: DWORD) -> Option<MONITORINFO> {
    let monitor = unsafe { MonitorFromWindow(window, default) };
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        rcMonitor: empty_rect(),
        rcWork: empty_rect(),
        dwFlags: 0,
    };
    report(
        unsafe { GetMonitorInfoW(monitor, &mut info) } != 0,
        "read the monitor dimensions",
    )
    .then_some(info)
}

fn placement(window: HWND) -> Option<WINDOWPLACEMENT> {
    let mut placement = WINDOWPLACEMENT {
        length: size_of::<WINDOWPLACEMENT>() as u32,
        flags: 0,
        showCmd: 0,
        ptMinPosition: winapi::shared::windef::POINT { x: 0, y: 0 },
        ptMaxPosition: winapi::shared::windef::POINT { x: 0, y: 0 },
        rcNormalPosition: empty_rect(),
    };
    report(
        unsafe { GetWindowPlacement(window, &mut placement) } != 0,
        "read the window placement",
    )
    .then_some(placement)
}

fn bounds(window: HWND) -> Option<RECT> {
    let mut rect = empty_rect();
    report(
        unsafe { GetWindowRect(window, &mut rect) } != 0,
        "read the window bounds",
    )
    .then_some(rect)
}

fn empty_rect() -> RECT {
    RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    }
}

fn show_normal(window: HWND, mut placement: WINDOWPLACEMENT) {
    if visible(window) {
        placement.showCmd = SW_SHOWNOACTIVATE as u32;
        placement.flags = 0;
        place(window, &placement);
    }
}

fn mini_bounds(work: RECT, least: (i32, i32)) -> RECT {
    let preferred = (work.right - work.left) * 30 / 100;
    let width = preferred.max(least.0);
    let height = (width * 9 / 16).max(least.1);
    let (right, bottom) = (work.right - 24, work.bottom - 24);
    RECT {
        left: right - width,
        top: bottom - height,
        right,
        bottom,
    }
}

fn position(window: HWND, on_top: bool, bounds: Option<RECT>, frame_changed: bool) {
    let mut flags = SWP_NOACTIVATE | SWP_NOOWNERZORDER;
    if bounds.is_none() {
        flags |= SWP_NOMOVE | SWP_NOSIZE;
    }
    if frame_changed {
        flags |= SWP_FRAMECHANGED;
    }
    let rect = bounds.unwrap_or_else(empty_rect);
    let order = if on_top { HWND_TOPMOST } else { HWND_NOTOPMOST };
    report(
        unsafe {
            SetWindowPos(
                window,
                order,
                rect.left,
                rect.top,
                rect.right - rect.left,
                rect.bottom - rect.top,
                flags,
            )
        } != 0,
        "position the window",
    );
    if !on_top && is_on_top(window) {
        // A successful HWND_NOTOPMOST can leave the window in the topmost group.
        report(
            unsafe {
                SetWindowPos(
                    window,
                    HWND_BOTTOM,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
                )
            } != 0,
            "remove the window from the topmost group",
        );
    }
}

fn report(ok: bool, action: &str) -> bool {
    if !ok {
        eprintln!("Could not {action}: {}", io::Error::last_os_error());
    }
    ok
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{cell::Cell, ffi::OsStr, os::windows::ffi::OsStrExt, ptr::null};
    use winapi::{
        shared::{
            minwindef::{BOOL, HINSTANCE, LPARAM, LRESULT, TRUE, UINT, WPARAM},
            windef::{HDC, HMONITOR, LPRECT},
        },
        um::{
            libloaderapi::GetModuleHandleW,
            winuser::{
                CreateWindowExW, DefWindowProcW, DestroyWindow, EnumDisplayMonitors,
                RegisterClassW, ShowWindow, UnregisterClassW, SW_SHOWMAXIMIZED, SW_SHOWNA,
                WM_WINDOWPOSCHANGED, WNDCLASSW, WS_OVERLAPPEDWINDOW,
            },
        },
    };

    #[test]
    fn the_least_size_fits_on_a_small_laptop_with_large_letters() {
        let laptop = RECT {
            left: 1920,
            top: 0,
            right: 1920 + 1366,
            bottom: 768 - 60,
        };
        assert_eq!(within((1500, 900), laptop), (1366, 708));
        assert_eq!(within((1000, 600), laptop), (1000, 600));
    }

    thread_local! {
        static SHOWN_DURING_POSITION_CHANGE: Cell<bool> = const { Cell::new(false) };
    }

    struct TestWindow {
        window: HWND,
        instance: HINSTANCE,
        class: Vec<u16>,
    }

    impl TestWindow {
        fn new() -> Self {
            let mut test = Self {
                window: null_mut(),
                instance: unsafe { GetModuleHandleW(null()) },
                class: OsStr::new(&format!("shell-clean-{}", uuid::Uuid::new_v4()))
                    .encode_wide()
                    .chain([0])
                    .collect(),
            };
            let class = WNDCLASSW {
                style: 0,
                lpfnWndProc: Some(window_proc),
                cbClsExtra: 0,
                cbWndExtra: 0,
                hInstance: test.instance,
                hIcon: null_mut(),
                hCursor: null_mut(),
                hbrBackground: null_mut(),
                lpszMenuName: null(),
                lpszClassName: test.class.as_ptr(),
            };
            assert_ne!(
                unsafe { RegisterClassW(&class) },
                0,
                "{}",
                io::Error::last_os_error()
            );
            test.window = unsafe {
                CreateWindowExW(
                    0,
                    test.class.as_ptr(),
                    test.class.as_ptr(),
                    WS_OVERLAPPEDWINDOW,
                    75,
                    90,
                    620,
                    440,
                    null_mut(),
                    null_mut(),
                    test.instance,
                    null_mut(),
                )
            };
            assert!(!test.window.is_null(), "{}", io::Error::last_os_error());
            test
        }

        fn show(&self, maximized: bool) {
            unsafe {
                ShowWindow(
                    self.window,
                    if maximized {
                        SW_SHOWMAXIMIZED
                    } else {
                        SW_SHOWNOACTIVATE
                    },
                )
            };
        }
    }

    impl Drop for TestWindow {
        fn drop(&mut self) {
            if !self.window.is_null() {
                unsafe { DestroyWindow(self.window) };
            }
            unsafe { UnregisterClassW(self.class.as_ptr(), self.instance) };
        }
    }

    unsafe extern "system" fn window_proc(
        window: HWND,
        msg: UINT,
        w: WPARAM,
        l: LPARAM,
    ) -> LRESULT {
        if msg == WM_WINDOWPOSCHANGED && visible(window) {
            SHOWN_DURING_POSITION_CHANGE.set(true);
        }
        unsafe { DefWindowProcW(window, msg, w, l) }
    }

    fn rect(rect: RECT) -> (i32, i32, i32, i32) {
        (rect.left, rect.top, rect.right, rect.bottom)
    }

    fn other_monitor(window: HWND) -> Option<RECT> {
        unsafe extern "system" fn collect(
            monitor: HMONITOR,
            _: HDC,
            rect: LPRECT,
            data: LPARAM,
        ) -> BOOL {
            let (original, other) = unsafe { &mut *(data as *mut (HMONITOR, Option<RECT>)) };
            if monitor != *original && other.is_none() {
                *other = Some(unsafe { *rect });
            }
            TRUE
        }

        let mut monitors = (
            unsafe { MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST) },
            None,
        );
        assert_ne!(
            unsafe {
                EnumDisplayMonitors(
                    null_mut(),
                    null(),
                    Some(collect),
                    (&mut monitors as *mut _) as LPARAM,
                )
            },
            0,
            "{}",
            io::Error::last_os_error()
        );
        monitors.1
    }

    fn check_maximized_round_trip(set_mode: fn(&mut WindowFrame, HWND, bool), hide: bool) {
        let test = TestWindow::new();
        let window = test.window;
        test.show(true);
        let original_bounds = bounds(window).unwrap();
        let original_monitor = unsafe { MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST) };
        if let Some(other) = other_monitor(window) {
            show_normal(window, placement(window).unwrap());
            let left = other.left + (other.right - other.left) / 4;
            let top = other.top + (other.bottom - other.top) / 4;
            let normal = RECT {
                left,
                top,
                right: left + (other.right - other.left) / 2,
                bottom: top + (other.bottom - other.top) / 2,
            };
            position(window, false, Some(normal), false);
            assert_ne!(
                unsafe { MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST) },
                original_monitor
            );
            let normal = rect(placement(window).unwrap().rcNormalPosition);
            test.show(true);
            position(window, false, Some(original_bounds), false);
            assert_eq!(rect(placement(window).unwrap().rcNormalPosition), normal);
        } else {
            eprintln!("Skipping the split between the maximized and normal monitors on a one-screen setup");
        }
        assert!(maximized(window));
        assert_eq!(rect(bounds(window).unwrap()), rect(original_bounds));
        let normal = rect(placement(window).unwrap().rcNormalPosition);

        let mut frame = WindowFrame::default();
        set_mode(&mut frame, window, true);
        assert!(!maximized(window));
        if hide {
            unsafe { ShowWindow(window, SW_HIDE) };
            SHOWN_DURING_POSITION_CHANGE.set(false);
        }
        set_mode(&mut frame, window, false);
        assert_eq!(visible(window), !hide);
        assert!(maximized(window));
        assert_eq!(
            unsafe { MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST) },
            original_monitor
        );
        assert_eq!(rect(bounds(window).unwrap()), rect(original_bounds));
        assert_eq!(rect(placement(window).unwrap().rcNormalPosition), normal);
        if hide {
            assert!(
                !SHOWN_DURING_POSITION_CHANGE.get(),
                "the window flashed during restore"
            );
            unsafe { ShowWindow(window, SW_SHOWNA) };
            assert!(visible(window));
            assert!(maximized(window));
            assert_eq!(rect(bounds(window).unwrap()), rect(original_bounds));
        }
    }

    #[test]
    #[ignore = "it opens windows on the main screen: run it when nobody uses the computer"]
    fn full_screen_restores_maximized_screen_when_visible_or_hidden() {
        for hide in [false, true] {
            check_maximized_round_trip(WindowFrame::set_full_screen, hide);
        }
    }

    #[test]
    #[ignore = "it opens windows on the main screen: run it when nobody uses the computer"]
    fn mini_player_restores_maximized_screen_when_visible_or_hidden() {
        for hide in [false, true] {
            check_maximized_round_trip(WindowFrame::set_mini_player, hide);
        }
    }

    #[test]
    #[ignore = "it opens windows on the main screen: run it when nobody uses the computer"]
    fn full_screen_restores_normal_bounds_and_topmost() {
        let test = TestWindow::new();
        let window = test.window;
        test.show(false);
        let mut frame = WindowFrame::default();
        frame.toggle_on_top(window);
        let normal = rect(bounds(window).unwrap());
        let style_before = style(window, GWL_STYLE);
        let screen = monitor(window, MONITOR_DEFAULTTONEAREST).unwrap();
        frame.set_full_screen(window, true);
        frame.set_full_screen(window, true);
        frame.set_mini_player(window, true);
        assert!(!frame.is_mini_player());
        assert_eq!(frame.state(window) & 7, 4);
        assert_eq!(style(window, GWL_STYLE) & FRAME, 0);
        assert!(!is_on_top(window));
        assert_eq!(rect(bounds(window).unwrap()), rect(screen.rcMonitor));
        frame.set_full_screen(window, false);
        assert_eq!(rect(bounds(window).unwrap()), normal);
        assert_eq!(style(window, GWL_STYLE), style_before);
        assert!(is_on_top(window));
    }

    #[test]
    #[ignore = "it opens windows on the main screen: run it when nobody uses the computer"]
    fn full_screen_restores_maximized_placement_and_keeps_topmost_choice() {
        let test = TestWindow::new();
        let window = test.window;
        test.show(true);
        let mut frame = WindowFrame::default();
        let normal = rect(placement(window).unwrap().rcNormalPosition);
        frame.set_full_screen(window, true);
        assert_eq!(frame.state(window) & 7, 4);
        let full = rect(bounds(window).unwrap());
        frame.toggle_on_top(window);
        assert!(is_on_top(window));
        assert_eq!(rect(bounds(window).unwrap()), full);
        frame.set_full_screen(window, false);
        assert_eq!(frame.state(window) & 7, 2);
        assert!(is_on_top(window));
        assert_eq!(rect(placement(window).unwrap().rcNormalPosition), normal);
    }

    #[test]
    #[ignore = "it opens windows on the main screen: run it when nobody uses the computer"]
    fn mini_player_restores_normal_window_and_remembers_its_last_place() {
        let test = TestWindow::new();
        let window = test.window;
        test.show(false);
        let mut frame = WindowFrame::default();
        let normal = rect(bounds(window).unwrap());
        let screen = monitor(window, MONITOR_DEFAULTTONEAREST).unwrap();
        frame.set_mini_player(window, true);
        frame.set_full_screen(window, true);
        assert!(frame.is_mini_player());
        assert!(!frame.is_full_screen());
        assert!(is_on_top(window));
        assert_eq!(style(window, GWL_STYLE) & WS_MAXIMIZEBOX, 0);
        assert_eq!(
            rect(bounds(window).unwrap()),
            rect(mini_bounds(screen.rcWork, mini_player_least(window)))
        );
        let moved = RECT {
            left: 120,
            top: 100,
            right: 600,
            bottom: 420,
        };
        position(window, true, Some(moved), false);
        frame.set_mini_player(window, false);
        assert!(!is_on_top(window));
        assert_ne!(style(window, GWL_STYLE) & WS_MAXIMIZEBOX, 0);
        assert_eq!(rect(bounds(window).unwrap()), normal);
        frame.set_mini_player(window, true);
        assert_eq!(rect(bounds(window).unwrap()), rect(moved));
        frame.set_mini_player(window, false);
    }

    #[test]
    #[ignore = "it opens windows on the main screen: run it when nobody uses the computer"]
    fn mini_player_restores_maximized_window_and_topmost() {
        let test = TestWindow::new();
        let window = test.window;
        test.show(true);
        let mut frame = WindowFrame::default();
        frame.toggle_on_top(window);
        let normal = rect(placement(window).unwrap().rcNormalPosition);
        frame.set_mini_player(window, true);
        assert!(!maximized(window));
        assert!(is_on_top(window));
        frame.set_mini_player(window, false);
        assert!(maximized(window));
        assert!(is_on_top(window));
        assert_eq!(rect(placement(window).unwrap().rcNormalPosition), normal);
    }

    #[test]
    #[ignore = "it opens windows on the main screen: run it when nobody uses the computer"]
    fn mini_player_does_not_show_a_hidden_window() {
        let test = TestWindow::new();
        let window = test.window;
        let mut frame = WindowFrame::default();
        frame.set_mini_player(window, true);
        assert!(!frame.is_mini_player());
        test.show(true);
        let normal = rect(placement(window).unwrap().rcNormalPosition);
        frame.set_mini_player(window, true);
        unsafe { ShowWindow(window, SW_HIDE) };
        frame.set_mini_player(window, false);
        assert!(!visible(window));
        assert!(!frame.is_mini_player());
        assert!(!is_on_top(window));
        assert_ne!(style(window, GWL_STYLE) & WS_MAXIMIZEBOX, 0);
        assert_eq!(rect(placement(window).unwrap().rcNormalPosition), normal);
    }
}
