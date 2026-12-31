//! Plays a real video with the upscaler and measures whether it stays smooth. Needs a graphics card, so it only
//! runs when it is asked for:
//!
//!     LAB_VIDEO=clip.mkv LAB_FOLDER=C:/lab cargo test --release upscaler::lab -- --ignored --nocapture
//!
//! - `LAB_FOLDER` gets the prepared shaders. An empty one is like the first time.
//! - `LAB_MODES` are the modes to try, with the seconds and the speed of each: `natural:6,bold:6:2`.
//! - `LAB_SIZE` is the size of the window: `3840x2160`.
//! - `LAB_VO=gpu` is the older way of drawing.

use super::{
    guard::time_per_picture,
    preparer::{cache_folder, HiddenWindow},
    Mode, Upscaler,
};
use libmpv2::Mpv;
use std::{
    env,
    sync::Arc,
    thread,
    time::{Duration, Instant},
};

/// A film shows a new picture every 42 ms, so this is one picture that came too late.
const TOO_LONG: Duration = Duration::from_millis(62);

#[test]
#[ignore = "needs a video and a graphics card"]
fn stays_smooth() {
    let size = setting("LAB_SIZE", "3840x2160");
    let (width, height) = size.split_once('x').unwrap();
    let window = HiddenWindow::new((width.parse().unwrap(), height.parse().unwrap())).unwrap();
    let mpv = Arc::new(player(&window));
    let (sender, messages) = flume::unbounded();
    let upscaler = Upscaler::new(Arc::clone(&mpv), sender);
    mpv.command("loadfile", &[&setting("LAB_VIDEO", "")])
        .unwrap();

    for step in format!("off:4,{}", setting("LAB_MODES", "natural:6,bold:6,off:3")).split(',') {
        let mut parts = step.split(':');
        let mode: Mode = parts.next().unwrap().parse().unwrap();
        let seconds: f64 = parts.next().map_or(5.0, |text| text.parse().unwrap());
        let speed: f64 = parts.next().map_or(1.0, |text| text.parse().unwrap());
        mpv.set_property("speed", speed).unwrap();
        upscaler.set_mode(mode, true);

        println!("{step}");
        let started = Instant::now();
        let mut stops = Stops::new(&mpv);
        while started.elapsed() < Duration::from_secs_f64(seconds) {
            window.handle_messages();
            stops.watch(&mpv);
            for message in messages.try_iter() {
                println!("  {:5.2}s {message}", started.elapsed().as_secs_f64());
            }
            thread::sleep(Duration::from_millis(1));
        }
        stops.print(&mpv);
    }
}

fn setting(name: &str, default: &str) -> String {
    env::var(name).unwrap_or_else(|_| default.to_owned())
}

/// Like the player of the app.
fn player(window: &HiddenWindow) -> Mpv {
    let vo = setting("LAB_VO", "gpu-next,gpu,");
    Mpv::with_initializer(|initializer| {
        initializer.set_property("wid", window.handle as i64)?;
        initializer.set_property("gpu-shader-cache-dir", cache_folder().unwrap())?;
        for (name, value) in [
            ("vo", vo.as_str()),
            ("gpu-context", "d3d11"),
            ("hwdec", "auto"),
            ("scale", "spline36"),
            ("deband", "yes"),
            ("audio", "no"),
            ("loop-file", "inf"),
        ]
        .iter()
        {
            initializer.set_property(name, *value)?;
        }
        Ok(())
    })
    .unwrap()
}

/// How long the pictures stay on screen.
struct Stops {
    picture: Option<i64>,
    changed: Instant,
    longest: Duration,
    too_long: usize,
    dropped_before: i64,
}

impl Stops {
    fn new(mpv: &Mpv) -> Self {
        Self {
            picture: None,
            changed: Instant::now(),
            longest: Duration::default(),
            too_long: 0,
            dropped_before: dropped(mpv),
        }
    }

    fn watch(&mut self, mpv: &Mpv) {
        let picture = mpv.get_property::<i64>("estimated-frame-number").ok();
        if picture == self.picture {
            return;
        }
        if self.picture.is_some() {
            let stop = self.changed.elapsed();
            self.longest = self.longest.max(stop);
            self.too_long += usize::from(stop > TOO_LONG);
        }
        self.picture = picture;
        self.changed = Instant::now();
    }

    fn print(&self, mpv: &Mpv) {
        let lost = dropped(mpv) - self.dropped_before;
        println!("  longest stop {:?}", self.longest);
        println!("  {} pictures too late, {lost} lost", self.too_long);
        // Last, because the question itself disturbs the video.
        let mut times: Vec<f64> = (0..9).filter_map(|_| time_per_picture(mpv)).collect();
        times.sort_by(f64::total_cmp);
        if let Some(middle) = times.get(times.len() / 2) {
            println!("  {middle:.1} ms per picture on the graphics card");
        }
    }
}

fn dropped(mpv: &Mpv) -> i64 {
    mpv.get_property("frame-drop-count").unwrap_or(0)
}
