//! Builds and localizes the system tray icon and its shortcut menu.

use std::{io, mem::size_of, ptr};

use native_windows_gui as nwg;
use winapi::um::winuser::{PostMessageW, SetMenuItemInfoW, MENUITEMINFOW, MIIM_STRING, WM_NULL};

use super::{about::APP_NAME, texts::text};

#[derive(Default)]
pub(super) struct SystemTray {
    pub(super) show_window: nwg::MenuItem,
    pub(super) on_top: nwg::MenuItem,
    pub(super) exit: nwg::MenuItem,
    menu: nwg::Menu,
    pub(super) icon: nwg::TrayNotification,
}

impl nwg::PartialUi for SystemTray {
    fn build_partial<W: Into<nwg::ControlHandle>>(
        data: &mut Self,
        parent: Option<W>,
    ) -> Result<(), nwg::NwgError> {
        let parent = parent
            .map(Into::into)
            .ok_or_else(|| nwg::NwgError::no_parent("SystemTray"))?;
        let icon = main_icon()?;
        nwg::TrayNotification::builder()
            .parent(parent)
            .icon(Some(&icon))
            .tip(Some(APP_NAME))
            .build(&mut data.icon)?;
        nwg::Menu::builder()
            .parent(parent)
            .popup(true)
            .build(&mut data.menu)?;
        for (item, label) in std::iter::zip(
            [&mut data.show_window, &mut data.on_top, &mut data.exit],
            labels(),
        ) {
            nwg::MenuItem::builder()
                .parent(&data.menu)
                .text(label)
                .build(item)?;
        }
        Ok(())
    }
}

pub(super) fn main_icon() -> Result<nwg::Icon, nwg::NwgError> {
    nwg::EmbedResource::load(None)?
        .icon_str("MAINICON", None)
        .ok_or_else(|| nwg::NwgError::resource_create("Could not load MAINICON"))
}

impl SystemTray {
    pub fn mark(&self, visible: bool, on_top: bool, can_toggle_top: bool) {
        self.show_window.set_checked(visible);
        self.on_top.set_checked(on_top);
        self.on_top.set_enabled(can_toggle_top);
    }

    pub fn open(&self) {
        for (item, label) in std::iter::zip([&self.show_window, &self.on_top, &self.exit], labels())
        {
            rename(item, label);
        }
        let (x, y) = nwg::GlobalCursor::position();
        self.menu.popup(x, y);
        if let Some((owner, _)) = self.menu.handle.pop_hmenu() {
            // Lets Windows dismiss this notification-area menu on an outside click next time.
            unsafe { PostMessageW(owner, WM_NULL, 0, 0) };
        }
    }
}

fn labels() -> [&'static str; 3] {
    [
        text("&Show window", "إظهار النافذة"),
        text("Always on &top", "دائمًا في المقدمة"),
        text("&Quit", "إنهاء"),
    ]
}

fn rename(item: &nwg::MenuItem, name: &str) {
    let Some((menu, id)) = item.handle.hmenu_item() else {
        return;
    };
    let mut wide: Vec<_> = name.encode_utf16().chain(Some(0)).collect();
    let info = MENUITEMINFOW {
        cbSize: size_of::<MENUITEMINFOW>() as u32,
        fMask: MIIM_STRING,
        fType: 0,
        fState: 0,
        wID: 0,
        hSubMenu: ptr::null_mut(),
        hbmpChecked: ptr::null_mut(),
        hbmpUnchecked: ptr::null_mut(),
        dwItemData: 0,
        dwTypeData: wide.as_mut_ptr(),
        cch: (wide.len() - 1) as u32,
        hbmpItem: ptr::null_mut(),
    };
    if unsafe { SetMenuItemInfoW(menu, id, 0, &info) } == 0 {
        eprintln!(
            "Could not rename a tray menu item: {}",
            io::Error::last_os_error()
        );
    }
}
