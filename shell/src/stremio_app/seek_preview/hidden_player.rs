//! A second, hidden mpv that keeps the video open, so a picture costs one jump and not a new start.
//!
//! The source is opened and its index read once. Each picture is then a jump to the closest picture that the video
//! can start from, with nothing played and no sound: it reads only that picture from the source.

use crate::stremio_app::folders;
use anyhow::{bail, Context};
use libmpv2::{events::Event, Mpv};
use std::{
    fmt, fs,
    path::PathBuf,
    time::{Duration, Instant},
};

/// The height of the picture, in pixels. The seek bar shows it smaller, so it stays sharp on a large screen.
const HEIGHT: u32 = 216;
/// A source gets this long to open. It is asked for the start of the file, its index and the first picture, and the
/// video that plays always comes before them.
const OPENING: Duration = Duration::from_secs(30);
/// A picture gets this long, then it is given up. The video stays open for the next one.
const JUMP: Duration = Duration::from_secs(15);
/// How often a picture on its way looks for a newer wish.
const CHECK: Duration = Duration::from_millis(30);

/// Nothing that the person set for the player, nothing on screen, no sound, and no reading ahead.
const OPTIONS: [(&str, &str); 24] = [
    ("config", "no"),
    ("load-scripts", "no"),
    ("ytdl", "no"),
    ("terminal", "no"),
    ("osc", "no"),
    ("input-default-bindings", "no"),
    ("vo", "null"),
    ("audio", "no"),
    ("sub", "no"),
    ("pause", "yes"),
    ("keep-open", "always"),
    // Only the picture that a video can start from: it needs nothing before it.
    ("hr-seek", "no"),
    // Reading ahead would fetch seconds of a video that is never played.
    ("cache", "no"),
    ("demuxer-readahead-secs", "0"),
    ("demuxer-max-bytes", "128KiB"),
    ("demuxer-max-back-bytes", "0"),
    ("network-timeout", "15"),
    // The graphics card decodes a picture six times as fast as the processor: 36 ms in place of 235 for a 1080p
    // HEVC video, and four times more for 4K. It copies the picture back, so it can be made small.
    ("hwdec", "auto-copy"),
    // Without the graphics card, one decoder thread gives the first picture without waiting for the ones after it.
    ("vd-lavc-threads", "1"),
    ("vd-lavc-skiploopfilter", "all"),
    ("vd-lavc-fast", "yes"),
    ("sws-scaler", "fast-bilinear"),
    ("screenshot-format", "jpg"),
    ("screenshot-jpeg-quality", "80"),
];

/// The source has not given the picture in time. It can still give the next one.
#[derive(Debug)]
pub struct TooSlow;

impl fmt::Display for TooSlow {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("no picture in time")
    }
}

impl std::error::Error for TooSlow {}

pub struct HiddenPlayer {
    mpv: Mpv,
    url: String,
    file: PathBuf,
    /// Where the video was opened, until the first jump: that picture is there already.
    opened_at: Option<f64>,
}

impl HiddenPlayer {
    /// Opens the video at `time`, in seconds, so the source is not asked for its first picture before that one.
    pub fn open(url: &str, time: f64) -> anyhow::Result<Self> {
        let mpv = Mpv::with_initializer(|initializer| {
            for (name, value) in OPTIONS.iter() {
                initializer.set_property(name, *value)?;
            }
            // Made small as it is decoded, so the picture is never made at the size of the video.
            initializer.set_property("vf", format!("scale=-2:{HEIGHT}"))?;
            initializer.set_property("start", format!("{:.3}", time.max(0.0)))?;
            Ok(())
        })?;
        mpv.disable_deprecated_events()?;
        let player = Self {
            mpv,
            url: url.to_owned(),
            file: folders::temporary("seek.jpg"),
            opened_at: Some(time),
        };
        player.mpv.command("loadfile", &[url])?;
        // Paused, it shows its first picture and waits.
        let deadline = Instant::now() + OPENING;
        loop {
            match player.next_event(deadline)? {
                Some(Happened::Restart) => return Ok(player),
                Some(Happened::Seek) | None => {}
            }
        }
    }

    pub fn url(&self) -> &str {
        &self.url
    }

    /// The picture at `time`, in seconds, or `None` when `replaced` says that a newer wish stopped it.
    pub fn picture(
        &mut self,
        time: f64,
        replaced: impl Fn() -> bool,
    ) -> anyhow::Result<Option<Vec<u8>>> {
        if self.opened_at.take() != Some(time) && !self.jump(time, replaced)? {
            return Ok(None);
        }
        let path = self.file.to_str().context("no path for the picture")?;
        self.mpv.command("screenshot-to-file", &[path, "video"])?;
        let bytes = fs::read(&self.file)?;
        if bytes.is_empty() {
            bail!("an empty picture");
        }
        Ok(Some(bytes))
    }

    /// False when `replaced` stopped it.
    fn jump(&self, time: f64, replaced: impl Fn() -> bool) -> anyhow::Result<bool> {
        // The end of a jump that was given up must not count for this one.
        while self.mpv.wait_event(0.0).is_some() {}
        self.mpv.command(
            "seek",
            &[&format!("{:.3}", time.max(0.0)), "absolute+keyframes"],
        )?;
        let deadline = Instant::now() + JUMP;
        let mut jumped = false;
        loop {
            if replaced() {
                return Ok(false);
            }
            match self.next_event(deadline)? {
                Some(Happened::Seek) => jumped = true,
                Some(Happened::Restart) if jumped => return Ok(true),
                Some(Happened::Restart) | None => {}
            }
        }
    }

    /// Waits up to `CHECK` for what the player says, and fails when the deadline went by or the video ended.
    fn next_event(&self, deadline: Instant) -> anyhow::Result<Option<Happened>> {
        if Instant::now() >= deadline {
            bail!(TooSlow);
        }
        match self.mpv.wait_event(CHECK.as_secs_f64()) {
            Some(Ok(Event::Seek)) => Ok(Some(Happened::Seek)),
            Some(Ok(Event::PlaybackRestart)) => Ok(Some(Happened::Restart)),
            Some(Ok(Event::EndFile(_))) | Some(Ok(Event::Shutdown)) => bail!("the video ended"),
            Some(Err(error)) => bail!("the player failed: {error}"),
            Some(Ok(_)) | None => Ok(None),
        }
    }
}

enum Happened {
    Seek,
    Restart,
}

impl Drop for HiddenPlayer {
    fn drop(&mut self) {
        fs::remove_file(&self.file).ok();
    }
}
