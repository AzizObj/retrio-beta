//! Checks the actual mpv properties at the start of loadfile.

use std::{ffi::CString, time::Instant};

use libmpv2::events::mpv_event_id;
use libmpv2_sys as sys;
use serde_json::json;

use super::{headless, Film, TestPlayer, WATCHDOG};

#[test]
fn screen_colors_are_initialized_and_reapplied_before_mpv_opens_the_file() {
    let film = Film::new();
    let mpv = headless();
    let hooks = mpv.create_client(None).unwrap();
    let ctx = hooks.ctx.as_ptr();
    let name = CString::new("on_load").unwrap();
    assert_eq!(unsafe { sys::mpv_hook_add(ctx, 1, name.as_ptr(), 0) }, 0);
    mpv.set_property("target-prim", "bt.2020").unwrap();
    let player = TestPlayer::with_mpv(mpv);
    player.request("mpv-observe-prop", json!("mpv-version"));
    player.next("mpv-prop-change");
    let primaries = || player.mpv.get_property::<String>("target-prim").unwrap();
    let filter = || player.mpv.get_property::<String>("vf").unwrap();
    assert_eq!(primaries(), "auto");
    let no_filter = filter();

    player.mpv.set_property("target-prim", "bt.2020").unwrap();
    player.request("mpv-set-gpu-video-processing", json!(false));
    player.request("mpv-set-prop", json!(["vo", "null"]));
    player.request("mpv-set-prop", json!(["vf", "hflip"]));
    player.open(&film.path);

    let deadline = Instant::now() + WATCHDOG;
    let id = loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        assert!(!remaining.is_zero(), "mpv did not reach its on_load hook");
        let event = unsafe { &*sys::mpv_wait_event(ctx, remaining.as_secs_f64()) };
        if event.event_id == mpv_event_id::Hook {
            break unsafe { (*event.data.cast::<sys::mpv_event_hook>()).id };
        }
    };
    let at_load = primaries();
    let filter_at_load = filter();
    assert_eq!(unsafe { sys::mpv_hook_continue(ctx, id) }, 0);
    assert_eq!(at_load, "auto");
    assert_eq!(filter_at_load, no_filter);
    player.ready(1);
    assert_eq!(
        player.mpv.get_property::<String>("current-vo").unwrap(),
        "null"
    );
    player.finish();
}
