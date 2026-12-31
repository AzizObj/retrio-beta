//! Coordinates placement, visibility, and the two alternate window modes.

use std::cell::Cell;

use native_windows_gui as nwg;
use winapi::um::winuser::{ShowWindow, SW_HIDE, SW_RESTORE, SW_SHOW, SW_SHOWMAXIMIZED};

use super::{native, MainWindow};
use crate::stremio_app::{
    limits::MIN_WINDOW_SIZE, page, window_frame, window_settings::WindowSettings,
};

#[derive(Default)]
pub(super) struct Placement {
    deferred: Cell<bool>,
    shown: Cell<bool>,
}

impl MainWindow {
    pub(super) fn restore_place(&self) {
        window_frame::paint_title_bar(self.hwnd());
        if let Some(settings) = WindowSettings::load() {
            let mut placement = settings.to_window_placement();
            self.place
                .deferred
                .set(placement.showCmd == SW_SHOWMAXIMIZED as u32);
            placement.showCmd = SW_HIDE as u32;
            window_frame::place(self.hwnd(), &placement);
        } else {
            window_frame::center(
                self.hwnd(),
                (MIN_WINDOW_SIZE.width.0, MIN_WINDOW_SIZE.height.0),
            );
        }
    }

    pub(super) fn show(&self) {
        let window = self.hwnd();
        let visible = self.window.visible();
        let minimized = window_frame::is_minimized(window);
        let apply_maximize = self.place.deferred.get()
            && self
                .frame
                .try_borrow()
                .is_ok_and(|frame| !frame.is_full_screen() && !frame.is_mini_player());
        if !visible || minimized || apply_maximize {
            let show = show_command(apply_maximize, minimized);
            if apply_maximize {
                self.place.deferred.set(false);
            }
            self.place.shown.set(true);
            self.content.set_enabled(true);
            unsafe { ShowWindow(window, show) };
        }
        window_frame::bring_to_front(window);
        self.tell_state();
        self.tell_visibility(false);
    }

    fn hide(&self) {
        self.save_place();
        unsafe { ShowWindow(self.hwnd(), SW_HIDE) };
        self.content.set_enabled(false);
        self.tell_state();
        self.tell_visibility(false);
    }

    pub(super) fn toggle_visibility(&self) {
        if self.window.visible() {
            self.hide();
        } else {
            self.show();
        }
    }

    pub(super) fn close(&self, data: &nwg::EventData) {
        if let nwg::EventData::OnWindowClose(close) = data {
            close.close(false);
        }
        if self
            .frame
            .try_borrow()
            .is_ok_and(|frame| frame.is_mini_player())
        {
            self.mini_player(false);
        } else {
            self.hide();
        }
    }

    pub(super) fn save_place(&self) {
        if !self.place.shown.get() || self.place.deferred.get() || !self.window.visible() {
            return;
        }
        let regular = self
            .frame
            .try_borrow()
            .is_ok_and(|frame| !frame.is_full_screen() && !frame.is_mini_player());
        if regular {
            if let Err(error) = WindowSettings::save(self.hwnd()) {
                eprintln!("Could not save the window placement: {error}");
            }
        }
    }

    pub(super) fn maximized(&self) {
        self.resized();
        self.save_place();
    }

    pub(super) fn resized(&self) {
        native::fit_content(self.window.handle, self.content.handle);
        if self.splash.visible() {
            self.splash.fit(self.window.handle);
        } else {
            self.paint();
        }
        self.tell_state();
    }

    pub(super) fn minimum(&self, data: &nwg::EventData) {
        if let nwg::EventData::OnMinMaxInfo(info) = data {
            let (width, height) = native::minimum(self.window.handle, self.mini_size.get());
            info.set_min_size(width, height);
        }
    }

    pub(super) fn tell_state(&self) {
        if let Ok(frame) = self.frame.try_borrow() {
            self.send(page::window_state(frame.state(self.hwnd())));
        }
    }

    fn tell_visibility(&self, mode_changed: bool) {
        let visible = self.window.visible();
        let full_screen = self.frame.borrow().is_full_screen();
        if self.visibility.replace(Some(visible)) != Some(visible) || mode_changed {
            self.send(page::window_visibility(
                visible,
                u32::from(full_screen),
                full_screen,
            ));
        }
        self.mark_tray();
    }

    pub(super) fn mark_tray(&self) {
        if let Ok(frame) = self.frame.try_borrow() {
            self.tray.mark(
                self.window.visible(),
                window_frame::is_on_top(self.hwnd()),
                !frame.is_full_screen() && !frame.is_mini_player(),
            );
        }
    }

    pub(super) fn tray_menu(&self) {
        self.mark_tray();
        self.tray.open();
    }

    pub(super) fn toggle_on_top(&self) {
        if let Ok(mut frame) = self.frame.try_borrow_mut() {
            if !frame.is_full_screen() && !frame.is_mini_player() {
                frame.toggle_on_top(self.hwnd());
            }
        }
        self.mark_tray();
    }

    pub(super) fn full_screen(&self, on: bool) {
        if on && self.frame.borrow().is_mini_player() {
            self.set_mini_player(false);
        }
        self.set_full_screen(on);
    }

    fn set_full_screen(&self, on: bool) {
        let changed = {
            let mut frame = self.frame.borrow_mut();
            let before = frame.is_full_screen();
            frame.set_full_screen(self.hwnd(), on);
            before != frame.is_full_screen()
        };
        if changed {
            if !on && self.window.visible() && self.place.deferred.get() {
                self.show();
            }
            self.tell_state();
            self.tell_visibility(true);
        }
    }

    pub(super) fn mini_player(&self, on: bool) {
        if on && self.frame.borrow().is_full_screen() {
            self.set_full_screen(false);
        }
        self.set_mini_player(on);
    }

    fn set_mini_player(&self, on: bool) {
        let (before, after) = {
            let mut frame = self.frame.borrow_mut();
            let before = frame.is_mini_player();
            // The native frame change can call OnMinMaxInfo before it returns.
            self.mini_size.set(on);
            frame.set_mini_player(self.hwnd(), on);
            (before, frame.is_mini_player())
        };
        self.mini_size.set(after);
        self.send(page::mini_player(after));
        if before != after {
            self.tell_state();
            self.mark_tray();
        }
    }
}

fn show_command(deferred_maximize: bool, minimized: bool) -> i32 {
    match (deferred_maximize, minimized) {
        (true, _) => SW_SHOWMAXIMIZED,
        (false, true) => SW_RESTORE,
        (false, false) => SW_SHOW,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_show_applies_saved_maximization_and_focus_restores_minimized_windows() {
        assert_eq!(show_command(true, false), SW_SHOWMAXIMIZED);
        assert_eq!(show_command(false, true), SW_RESTORE);
        assert_eq!(show_command(false, false), SW_SHOW);
    }
}
