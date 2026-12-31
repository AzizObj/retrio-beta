//! Handles WebView2 accelerator keys and decodes native media commands.

use std::{
    cell::Cell,
    time::{Duration, Instant},
};

use webview2::{Controller, Result};
use webview2_sys::KeyEventKind;
use winapi::{
    shared::minwindef::LPARAM,
    um::winuser::{
        GetKeyState, APPCOMMAND_MEDIA_NEXTTRACK, APPCOMMAND_MEDIA_PAUSE, APPCOMMAND_MEDIA_PLAY,
        APPCOMMAND_MEDIA_PLAY_PAUSE, APPCOMMAND_MEDIA_PREVIOUSTRACK, GET_APPCOMMAND_LPARAM,
        VK_CONTROL, VK_F7, VK_LEFT, VK_RIGHT,
    },
};

const REPEAT_INTERVAL: Duration = Duration::from_millis(150);
const F: i32 = b'F' as i32;

pub(super) fn bind(controller: &Controller) -> Result<()> {
    let arrows = Arrows::default();
    let block_f = Cell::new(false);
    controller.add_accelerator_key_pressed(move |_, args| {
        let key = args.get_virtual_key()? as i32;
        let down = matches!(
            args.get_key_event_kind()?,
            KeyEventKind::KeyDown | KeyEventKind::SystemKeyDown
        );
        let blocked = match key {
            VK_F7 => true,
            F if down => {
                let control = unsafe { GetKeyState(VK_CONTROL) } < 0;
                block_f.set(control);
                control
            }
            F => block_f.replace(false),
            VK_LEFT | VK_RIGHT if down => {
                let repeated = args.get_physical_key_status()?.was_key_down != 0;
                arrows.block(key, repeated, Instant::now())
            }
            _ => false,
        };
        if blocked {
            args.put_handled(true)?;
        }
        Ok(())
    })?;
    Ok(())
}

#[derive(Default)]
struct Arrows {
    left: Cell<Option<Instant>>,
    right: Cell<Option<Instant>>,
}

impl Arrows {
    fn block(&self, key: i32, repeated: bool, now: Instant) -> bool {
        let last = if key == VK_LEFT {
            &self.left
        } else {
            &self.right
        };
        if repeated
            && last
                .get()
                .is_some_and(|last| now.saturating_duration_since(last) < REPEAT_INTERVAL)
        {
            return true;
        }
        last.set(Some(now));
        false
    }
}

pub(super) fn app_command(lparam: LPARAM) -> Option<&'static str> {
    match GET_APPCOMMAND_LPARAM(lparam) {
        APPCOMMAND_MEDIA_PLAY | APPCOMMAND_MEDIA_PAUSE | APPCOMMAND_MEDIA_PLAY_PAUSE => {
            Some("play-pause")
        }
        APPCOMMAND_MEDIA_NEXTTRACK => Some("next-track"),
        APPCOMMAND_MEDIA_PREVIOUSTRACK => Some("previous-track"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn throttles_repeats_per_arrow_and_always_accepts_a_new_press() {
        let arrows = Arrows::default();
        let start = Instant::now();
        let time = |ms| start + Duration::from_millis(ms);
        assert!(!arrows.block(VK_LEFT, false, time(0)));
        assert!(arrows.block(VK_LEFT, true, time(149)));
        assert!(!arrows.block(VK_RIGHT, false, time(149)));
        assert!(!arrows.block(VK_LEFT, true, time(150)));
        assert!(arrows.block(VK_RIGHT, true, time(150)));
        assert!(arrows.block(VK_LEFT, true, time(170)));
        assert!(!arrows.block(VK_LEFT, false, time(170)));
        assert!(arrows.block(VK_LEFT, true, time(319)));
        assert!(!arrows.block(VK_LEFT, true, time(320)));
        assert!(!arrows.block(VK_RIGHT, true, time(320)));
        assert!(arrows.block(VK_RIGHT, true, time(321)));
    }

    #[test]
    fn reads_command_bits_and_leaves_unrelated_commands_to_windows() {
        for (command, name) in [
            (46, "play-pause"),
            (47, "play-pause"),
            (14, "play-pause"),
            (11, "next-track"),
            (12, "previous-track"),
        ] {
            for device in [0, 0x8000, 0x1000] {
                assert_eq!(app_command(((device | command) << 16) | 4), Some(name));
            }
        }
        for command in [0, 10, 13, 45, 48] {
            assert!(app_command(command << 16).is_none());
        }
    }
}
