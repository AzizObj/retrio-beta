//! Follows the window's monitor and updates mpv's output colours and NVIDIA video filter.

use std::{sync::Arc, thread, time::Duration};

use flume::{Receiver, RecvTimeoutError, Sender};
use libmpv2::Mpv;
use serde::Deserialize;

use crate::stremio_app::upscaler::Upscaler;

use super::monitor;

const CHECK: Duration = Duration::from_millis(500);
const COLOR_PROPERTIES: [&str; 4] = [
    "d3d11-output-csp",
    "target-colorspace-hint",
    "target-trc",
    "target-prim",
];

pub(super) enum Message {
    Video(u64, bool),
    Apply(Change, Sender<()>),
    FilterSet,
}

pub(super) enum Change {
    Gpu(bool),
    OutputChanged,
    Open(u64),
}

pub(super) fn start(mpv: Arc<Mpv>, window: isize, upscaler: Arc<Upscaler>) -> Sender<Message> {
    let mut screen = Screen::default();
    screen.update_colors(
        &mpv,
        monitor::nearest(window).and_then(|monitor| monitor.hdr),
    );
    let (sender, receiver) = flume::unbounded();
    thread::spawn(move || run(screen, &mpv, window, &upscaler, &receiver));
    sender
}

pub(super) fn apply(screen: &Sender<Message>, change: Change) -> bool {
    let (done, applied) = flume::bounded(1);
    if screen.send(Message::Apply(change, done)).is_ok() && applied.recv().is_ok() {
        true
    } else {
        eprintln!("The mpv screen worker stopped");
        false
    }
}

#[derive(Default)]
struct Screen {
    number: u64,
    open: bool,
    gpu: bool,
    colors: [Option<&'static str>; 4],
    filter: Option<String>,
    filter_overridden: bool,
}

fn run(
    mut screen: Screen,
    mpv: &Mpv,
    window: isize,
    upscaler: &Upscaler,
    requests: &Receiver<Message>,
) {
    loop {
        let request = if screen.open {
            requests.recv_timeout(CHECK)
        } else {
            requests.recv().map_err(|_| RecvTimeoutError::Disconnected)
        };
        match request {
            Ok(Message::Video(number, open)) if number >= screen.number => {
                (screen.number, screen.open) = (number, open);
                if !open {
                    continue;
                }
            }
            Ok(Message::Video(_, _)) => continue,
            Ok(Message::FilterSet) => {
                screen.filter_overridden = true;
                continue;
            }
            Ok(Message::Apply(change, done)) => {
                match change {
                    Change::Gpu(on) => screen.gpu = on,
                    Change::OutputChanged => screen.colors = [None; 4],
                    // Until StartFile, video-params can still describe the previous file.
                    Change::Open(number) => (screen.number, screen.open) = (number, false),
                }
                if std::mem::take(&mut screen.filter_overridden) {
                    screen.filter = None;
                }
                screen.update(mpv, window, upscaler.is_active());
                done.send(()).ok();
                continue;
            }
            Err(RecvTimeoutError::Timeout) => (),
            Err(RecvTimeoutError::Disconnected) => break,
        }
        screen.update(mpv, window, upscaler.is_active());
    }
}

impl Screen {
    fn update(&mut self, mpv: &Mpv, window: isize, upscaling: bool) {
        let monitor = monitor::nearest(window);
        let hdr = monitor.as_ref().and_then(|monitor| monitor.hdr);
        self.update_colors(mpv, hdr);
        let video_height = if self.gpu && self.open && !upscaling {
            video_params(mpv).and_then(|video| video.h)
        } else {
            None
        };
        let height = monitor.and_then(|monitor| monitor.height);
        let filter = self.filter_for(hdr, upscaling, height, video_height);
        if self.filter.as_deref() != Some(&filter) && set(mpv, "vf", &filter) {
            self.filter = Some(filter);
            self.filter_overridden = false;
        }
    }

    fn update_colors(&mut self, mpv: &Mpv, hdr: Option<bool>) {
        for ((name, previous), wanted) in COLOR_PROPERTIES
            .iter()
            .copied()
            .zip(&mut self.colors)
            .zip(colors(hdr))
        {
            if *previous != Some(wanted) && set(mpv, name, wanted) {
                *previous = Some(wanted);
            }
        }
    }

    fn filter_for(
        &self,
        hdr: Option<bool>,
        upscaling: bool,
        screen_height: Option<u32>,
        video_height: Option<u32>,
    ) -> String {
        filter(
            self.gpu && !upscaling,
            self.gpu && hdr == Some(true),
            screen_height,
            video_height,
        )
    }
}

fn set(mpv: &Mpv, name: &str, value: &str) -> bool {
    if let Err(error) = mpv.set_property(name, value) {
        eprintln!("Cannot set screen property {name}: {error}");
        return false;
    }
    true
}

fn colors(hdr: Option<bool>) -> [&'static str; 4] {
    if hdr == Some(false) {
        ["srgb", "yes", "auto", "bt.709"]
    } else {
        ["auto"; 4]
    }
}

#[derive(Deserialize)]
struct Video {
    h: Option<u32>,
}

fn video_params(mpv: &Mpv) -> Option<Video> {
    serde_json::from_str(&mpv.get_property::<String>("video-params").ok()?).ok()
}

fn filter(scaling: bool, hdr: bool, screen: Option<u32>, video: Option<u32>) -> String {
    let mut options = Vec::new();
    if scaling {
        let factor = screen
            .filter(|&height| height > 0)
            .zip(video.filter(|&height| height > 0))
            .map_or(1.0, |(screen, video)| {
                (f64::from(screen) / f64::from(video)).clamp(1.0, 4.0)
            });
        options.push(format!("scaling-mode=nvidia:scale={factor:.2}"));
    }
    if hdr {
        options.push("format=x2bgr10:nvidia-true-hdr".into());
    }
    if options.is_empty() {
        String::new()
    } else {
        format!("d3d11vpp={}", options.join(":"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_each_filter_with_bounded_scaling() {
        assert_eq!(filter(false, false, Some(1080), Some(720)), "");
        assert_eq!(
            filter(false, true, None, None),
            "d3d11vpp=format=x2bgr10:nvidia-true-hdr"
        );
        assert_eq!(
            filter(true, true, Some(1080), Some(720)),
            "d3d11vpp=scaling-mode=nvidia:scale=1.50:format=x2bgr10:nvidia-true-hdr"
        );
        assert_eq!(
            filter(true, false, Some(2160), Some(360)),
            "d3d11vpp=scaling-mode=nvidia:scale=4.00"
        );
        for (screen, video) in [
            (None, Some(720)),
            (Some(1080), None),
            (Some(1080), Some(0)),
            (Some(720), Some(1080)),
        ] {
            assert_eq!(
                filter(true, false, screen, video),
                "d3d11vpp=scaling-mode=nvidia:scale=1.00"
            );
        }
    }

    #[test]
    fn unknown_displays_keep_automatic_colors() {
        assert_eq!(colors(None), ["auto"; 4]);
        assert_eq!(colors(Some(true)), ["auto"; 4]);
        assert_eq!(colors(Some(false)), ["srgb", "yes", "auto", "bt.709"]);
    }

    #[test]
    fn hdr_conversion_needs_only_the_users_choice_and_an_hdr_screen() {
        let mut screen = Screen {
            gpu: true,
            ..Screen::default()
        };
        let hdr = "format=x2bgr10:nvidia-true-hdr";
        assert!(screen
            .filter_for(Some(true), false, Some(2160), None)
            .contains(hdr));
        assert!(screen
            .filter_for(Some(true), true, Some(2160), Some(1080))
            .contains(hdr));
        for display in [None, Some(false)] {
            assert!(!screen
                .filter_for(display, false, Some(2160), None)
                .contains(hdr));
        }
        screen.gpu = false;
        assert_eq!(screen.filter_for(Some(true), false, Some(2160), None), "");
    }
}
