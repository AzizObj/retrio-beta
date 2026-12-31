//! Sharper anime on large screens. Small neural networks redraw every picture on the graphics card.
//!
//! - `mode`: what a person can choose, and the shaders behind it. A new look goes there.
//! - `shaders`: the shader files.
//! - `preparer`: gets the shaders ready before the video needs them.
//! - `guard`: notices when the graphics card cannot keep up.
//! - `picture`: the size and the speed of the video on screen.
//! - `lab`: measures all of this with a real video.

mod guard;
#[cfg(test)]
mod lab;
mod mode;
mod picture;
mod preparer;
mod shaders;

pub use mode::Mode;
pub use preparer::cache_folder;

use crate::stremio_app::page;
use flume::{Receiver, RecvTimeoutError, Sender};
use guard::Guard;
use libmpv2::Mpv;
use mode::Step;
use picture::Picture;
use preparer::Preparer;
use serde::Serialize;
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    thread,
    time::Duration,
};

const CHECK: Duration = Duration::from_millis(500);

/// What the web UI shows about the upscaler.
#[derive(Serialize, Clone, Copy, PartialEq)]
struct State {
    mode: Mode,
    status: Status,
    /// The graphics card could not keep up with the best step of the mode.
    lighter: bool,
    /// The heights of the video before and after.
    from: Option<u32>,
    to: Option<u32>,
}

#[derive(Serialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "kebab-case")]
enum Status {
    Off,
    /// There is no video yet.
    Waiting,
    /// The shaders are used for the first time.
    Preparing,
    Active,
    /// The video is already as sharp as the window.
    Fits,
    Slow,
    Failed,
}

enum Request {
    Mode {
        mode: Mode,
        chosen: bool,
    },
    /// Shows the original for as long as this is on.
    Compare(bool),
}

/// The part that the player talks to. The work is done by a thread of its own.
pub struct Upscaler {
    requests: Sender<Request>,
    active: Arc<AtomicBool>,
}

impl Upscaler {
    pub fn new(mpv: Arc<Mpv>, responses: Sender<String>) -> Self {
        let (requests, receiver) = flume::unbounded();
        let active = Arc::new(AtomicBool::new(false));
        let worker = Worker::new(mpv, Arc::clone(&active), responses);
        thread::spawn(move || worker.run(&receiver));
        Self { requests, active }
    }

    /// `chosen` means that the person picked the mode just now. Then every step gets another chance.
    pub fn set_mode(&self, mode: Mode, chosen: bool) {
        self.requests.send(Request::Mode { mode, chosen }).ok();
    }

    pub fn compare(&self, on: bool) {
        self.requests.send(Request::Compare(on)).ok();
    }

    /// Whether the video needs no other scaler now.
    pub fn is_active(&self) -> bool {
        self.active.load(Ordering::Relaxed)
    }
}

struct Worker {
    mpv: Arc<Mpv>,
    active: Arc<AtomicBool>,
    responses: Sender<String>,
    preparer: Preparer,
    guard: Guard,
    mode: Mode,
    /// The step for the video, and the one that the player has. They differ while the person compares.
    step: Option<&'static Step>,
    applied: Option<&'static Step>,
    comparing: bool,
    /// The shaders of the person's own mpv configuration.
    own_shaders: Option<String>,
    reported: Option<State>,
}

impl Worker {
    fn new(mpv: Arc<Mpv>, active: Arc<AtomicBool>, responses: Sender<String>) -> Self {
        Self {
            mpv,
            active,
            responses,
            preparer: Preparer::default(),
            guard: Guard::default(),
            mode: Mode::Off,
            step: None,
            applied: None,
            comparing: false,
            own_shaders: None,
            reported: None,
        }
    }

    fn run(mut self, requests: &Receiver<Request>) {
        loop {
            // Without a mode there is nothing to check.
            let request = if self.mode == Mode::Off {
                requests.recv().map_err(|_| RecvTimeoutError::Disconnected)
            } else {
                requests.recv_timeout(CHECK)
            };
            match request {
                Ok(Request::Mode { mode, chosen }) => self.set_mode(mode, chosen),
                Ok(Request::Compare(on)) => {
                    self.comparing = on;
                    self.show(self.step);
                }
                Err(RecvTimeoutError::Timeout) => (),
                Err(RecvTimeoutError::Disconnected) => break,
            }
            // Only the last of several requests counts.
            if requests.is_empty() && !self.comparing {
                self.check();
            }
        }
    }

    fn set_mode(&mut self, mode: Mode, chosen: bool) {
        self.mode = mode;
        self.comparing = false;
        self.guard.give_second_chances(chosen);
        // Every video asks again and waits for an answer.
        self.reported = None;
    }

    /// Finds out what the video needs now.
    fn check(&mut self) {
        if self.mode == Mode::Off {
            self.show(None);
            return self.report(Status::Off, None);
        }
        let picture = Picture::read(&self.mpv);
        if let (Some(step), Some(picture)) = (self.applied, &picture) {
            self.guard.check(&self.mpv, step, picture);
        }
        let step = self.best_step(picture.as_ref());
        let is_ready = step.is_some_and(|step| self.preparer.is_ready(&self.mpv, step.shaders));

        match (step, picture) {
            (step, None) => {
                // Then the first picture of the next video is already sharp.
                self.show(step.filter(|_| is_ready));
                self.report(Status::Waiting, None);
            }
            (Some(step), Some(picture)) if is_ready => {
                self.show(Some(step));
                self.report(Status::Active, Some(&picture));
            }
            (Some(step), Some(picture)) => {
                self.show(None);
                self.report(Status::Preparing, Some(&picture));
                if let Err(error) = self.preparer.prepare(&self.mpv, step.shaders) {
                    eprintln!("Cannot prepare the upscaler: {error:#}");
                    self.guard.block(step);
                }
            }
            (None, Some(picture)) => {
                self.show(None);
                self.report(self.why_nothing(&picture), Some(&picture));
            }
        }
    }

    /// The first step that helps this video and that the graphics card can do, as far as it is known.
    fn best_step(&self, picture: Option<&Picture>) -> Option<&'static Step> {
        let modern = video_output(&self.mpv).is_none_or(|name| name == "gpu-next");
        self.mode.steps().iter().find(|step| {
            (modern || !step.modern)
                && picture.is_none_or(|picture| step.helps(picture))
                && self.guard.allows(step, picture)
        })
    }

    fn why_nothing(&self, picture: &Picture) -> Status {
        let steps = self.mode.steps();
        if !steps.iter().any(|step| step.helps(picture)) {
            Status::Fits
        } else if steps.iter().any(|step| self.guard.was_too_slow(step)) {
            Status::Slow
        } else {
            Status::Failed
        }
    }

    /// Gives the shaders of a step to the player, or the person's own ones.
    fn show(&mut self, step: Option<&'static Step>) {
        self.step = step;
        self.active.store(step.is_some(), Ordering::Relaxed);
        let wanted = step.filter(|_| !self.comparing);
        if wanted.map(|step| step.name) == self.applied.map(|step| step.name) {
            return;
        }
        let mpv = &self.mpv;
        let own_shaders = self
            .own_shaders
            .get_or_insert_with(|| mpv.get_property("glsl-shaders").unwrap_or_default());
        let list = match wanted {
            Some(step) => shaders::install(step.shaders),
            None => Ok(own_shaders.clone()),
        };
        if let Err(error) = list.and_then(|list| Ok(mpv.set_property("glsl-shaders", list)?)) {
            eprintln!("Cannot use the upscaler: {error:#}");
            if let Some(step) = wanted {
                self.guard.block(step);
            }
        }
        self.applied = wanted;
        self.guard.restart();
    }

    /// Tells the web UI, if something is different now.
    fn report(&mut self, status: Status, picture: Option<&Picture>) {
        let lighter = self.step.is_some_and(|current| {
            let steps = self.mode.steps().iter();
            let mut better = steps.take_while(|step| step.name != current.name);
            better.any(|step| self.guard.was_too_slow(step))
        });
        let state = State {
            mode: self.mode,
            status,
            lighter,
            from: picture.map(|picture| picture.height.round() as u32),
            to: picture.map(|picture| picture.shown_height.round() as u32),
        };
        if self.reported != Some(state) {
            self.reported = Some(state);
            let message = page::message("upscaler-state", state);
            self.responses.send(message).ok();
        }
    }
}

/// The way that mpv draws. The text of the `vo` option cannot be used as it is, because mpv adds a mark of its own.
fn video_output(mpv: &Mpv) -> Option<String> {
    mpv.get_property::<String>("current-vo").ok().or_else(|| {
        let wanted = mpv.get_property::<String>("vo").ok()?;
        wanted.split(',').next().map(str::to_owned)
    })
}
