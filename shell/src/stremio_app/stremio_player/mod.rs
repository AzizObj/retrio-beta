//! Embeds mpv in the parent window and runs the page's player requests in order.

mod events;
mod hungry;
mod messages;
mod monitor;
mod mpv_api;
mod readiness;
mod screen;
mod settings;
mod subtitles;
#[cfg(test)]
mod tests;

use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, MutexGuard, PoisonError,
    },
    thread,
};

use flume::{Receiver, Sender};
use libmpv2::Mpv;
use native_windows_gui::{ControlHandle, NwgError, PartialUi};

use crate::stremio_app::{
    intro::IntroFinder, page, seek_preview::SeekPreview, stremio_server::engine,
    upscaler::Upscaler, volume_settings,
};

use events::{Events, Outputs};
use messages::{Failure, Refused, Request, Value};
use readiness::Readiness;
use subtitles::{Command, Subtitles};

static IS_OPEN: AtomicBool = AtomicBool::new(false);

/// Whether somebody has a film open, also while it stands still.
pub fn is_open() -> bool {
    IS_OPEN.load(Ordering::Relaxed)
}

#[derive(Default)]
pub struct Player {
    pub channel: page::Channel,
    pub mpv: Option<Arc<Mpv>>,
}

impl PartialUi for Player {
    fn build_partial<W: Into<ControlHandle>>(
        player: &mut Self,
        parent: Option<W>,
    ) -> Result<(), NwgError> {
        let window = parent
            .and_then(|parent| parent.into().hwnd())
            .map(|window| window as isize);
        player.mpv = window.and_then(|window| match settings::start(window) {
            Ok(mpv) => Some(Arc::new(mpv)),
            Err(error) => {
                eprintln!("Cannot start mpv: {error}");
                None
            }
        });
        if window.is_none() {
            eprintln!("Cannot start mpv without a parent window");
        }

        let (send, requests) = flume::unbounded();
        let (responses, receive) = flume::unbounded();
        player.channel.replace(Some((send, receive)));
        let mpv = player.mpv.clone();
        thread::spawn(move || run(mpv, window.unwrap_or_default(), &requests, &responses));
        Ok(())
    }
}

fn lock<T>(state: &Mutex<T>) -> MutexGuard<'_, T> {
    state.lock().unwrap_or_else(PoisonError::into_inner)
}

fn run(
    mpv: Option<Arc<Mpv>>,
    window: isize,
    requests: &Receiver<String>,
    responses: &Sender<String>,
) {
    let runtime = mpv.and_then(|mpv| match Runtime::new(mpv, window, responses.clone()) {
        Ok(runtime) => Some(runtime),
        Err(error) => {
            eprintln!("Cannot start the mpv workers: {error}");
            None
        }
    });
    if let Some(mut runtime) = runtime {
        runtime.run(requests);
    } else {
        unavailable(requests, responses);
    }
}

fn unavailable(requests: &Receiver<String>, responses: &Sender<String>) {
    let mut number = 0;
    let mut version_sent = false;
    while let Ok(text) = requests.recv() {
        match read(&text, responses) {
            Some(Request::Watch {
                name: "mpv-version",
                ..
            }) if !version_sent => {
                if let Some(message) = messages::changed("mpv-version", messages::Change::Text("0"))
                {
                    responses.send(message).ok();
                }
                version_sent = true;
            }
            Some(request @ (Request::Open { .. } | Request::Close)) => {
                number += 1;
                responses.send(messages::video_ready(number, false)).ok();
                if matches!(request, Request::Open { .. }) {
                    responses.send(messages::failed(Failure::NotLoaded)).ok();
                }
            }
            _ => (),
        }
    }
}

fn read(text: &str, responses: &Sender<String>) -> Option<Request> {
    match messages::read(text) {
        Ok(request) => Some(request),
        Err(Refused::UnsafeVideo) => {
            eprintln!("Refused an unsafe mpv video request");
            responses.send(messages::failed(Failure::NotSupported)).ok();
            None
        }
        Err(reason) => {
            eprintln!("Refused an mpv request: {reason:?}");
            None
        }
    }
}

struct Runtime {
    mpv: Arc<Mpv>,
    page: Sender<String>,
    readiness: Arc<Mutex<Readiness>>,
    events: Events,
    subtitles: Subtitles,
    screen: Sender<screen::Message>,
    hungry: Sender<hungry::Message>,
    upscaler: Arc<Upscaler>,
    intro: IntroFinder,
    preview: SeekPreview,
    volume: Sender<f64>,
    address: Option<String>,
}

impl Runtime {
    fn new(mpv: Arc<Mpv>, window: isize, page: Sender<String>) -> libmpv2::Result<Self> {
        let event_client = mpv.create_client(None)?;
        let subtitle_client = mpv.create_client(None)?;
        let readiness = Arc::new(Mutex::new(Readiness::default()));
        let subtitles = Subtitles::start(subtitle_client);
        let upscaler = Arc::new(Upscaler::new(mpv.clone(), page.clone()));
        let screen = screen::start(mpv.clone(), window, upscaler.clone());
        let hungry = hungry::start(mpv.clone(), readiness.clone());
        let events = Events::start(
            event_client,
            Outputs {
                page: page.clone(),
                readiness: readiness.clone(),
                screen: screen.clone(),
                subtitles: subtitles.events(),
                hungry: hungry.clone(),
            },
        );
        let intro = IntroFinder::new(mpv.clone(), page.clone());
        let preview = SeekPreview::new(mpv.clone(), page.clone());
        Ok(Self {
            mpv,
            page,
            readiness,
            events,
            subtitles,
            screen,
            hungry,
            upscaler,
            intro,
            preview,
            volume: volume_settings::start_saving(),
            address: None,
        })
    }

    fn run(&mut self, requests: &Receiver<String>) {
        while let Ok(text) = requests.recv() {
            if let Some(request) = read(&text, &self.page) {
                self.handle(request);
            }
        }
        let number = self.begin();
        if self.subtitles.reset(number) {
            self.stop();
        }
    }

    fn handle(&mut self, request: Request) {
        match request {
            Request::Open { .. } => IS_OPEN.store(true, Ordering::Relaxed),
            Request::Close => IS_OPEN.store(false, Ordering::Relaxed),
            _ => {}
        }
        match request {
            Request::Watch { name, kind } => self.events.watch(name, kind),
            Request::Set { name, value } => self.set(name, value),
            Request::Open { address, start } => self.open(address, start),
            Request::Close => self.close(),
            Request::AddSubtitle {
                address,
                title,
                language,
            } => {
                self.subtitles.queue(Command::Add {
                    address,
                    title,
                    language,
                });
            }
            Request::RemoveSubtitle(track) => self.subtitles.queue(Command::Remove(track)),
            Request::GpuVideoProcessing(on) => {
                screen::apply(&self.screen, screen::Change::Gpu(on));
            }
            Request::Upscaler { mode, chosen } => self.upscaler.set_mode(mode, chosen),
            Request::CompareUpscaler(on) => self.upscaler.compare(on),
            Request::FindIntro(request) => {
                if let Some(address) = &self.address {
                    self.intro.find(request, address.clone());
                }
            }
            Request::SeekPreview(request) => {
                if let Some(address) = &self.address {
                    self.preview.take(address.clone(), request);
                }
            }
        }
    }

    fn begin(&mut self) -> u64 {
        self.address = None;
        let mut state = lock(&self.readiness);
        let number = state.begin();
        self.hungry.send(hungry::Message::Reset).ok();
        number
    }

    fn open(&mut self, address: String, start: Option<f64>) {
        let number = self.begin();
        let cleared = self.subtitles.reset(number);
        let path = engine::for_player(&address);
        if let Err(error) = self
            .mpv
            .set_property("network-timeout", messages::patience(&path))
        {
            eprintln!("Cannot set mpv's network timeout: {error}");
        }
        self.page.send(messages::video_ready(number, false)).ok();
        if cleared && screen::apply(&self.screen, screen::Change::Open(number)) {
            // Hold the state until mpv returns the entry ID. StartFile can arrive before the command returns.
            let mut state = lock(&self.readiness);
            match mpv_api::load(&self.mpv, &path, start) {
                Ok(entry) => {
                    state.opened(entry);
                    self.address = Some(engine::without_keys(&address).into_owned());
                    return;
                }
                Err(code) => eprintln!("Cannot open a file in mpv: {code}"),
            }
        }
        self.screen.send(screen::Message::Video(number, false)).ok();
        self.page.send(messages::failed(Failure::NotLoaded)).ok();
    }

    fn close(&mut self) {
        let number = self.begin();
        let cleared = self.subtitles.reset(number);
        self.page.send(messages::video_ready(number, false)).ok();
        self.screen.send(screen::Message::Video(number, false)).ok();
        if cleared {
            self.stop();
        }
    }

    fn stop(&self) {
        if let Err(error) = self.mpv.command("stop", &[]) {
            eprintln!("Cannot stop mpv playback: {error}");
        }
    }

    fn set(&self, name: &str, value: Value) {
        let result = match (name, &value) {
            ("time-pos", _) => set_position(&self.mpv, &value),
            ("vo", Value::Text(text)) => self.mpv.set_property(name, video_output(text)),
            _ => set_property(&self.mpv, name, &value),
        };
        if let Err(error) = result {
            eprintln!("Cannot set mpv property {name}: {error}");
            return;
        }
        match name {
            "vo" => {
                screen::apply(&self.screen, screen::Change::OutputChanged);
            }
            "vf" => {
                self.screen.send(screen::Message::FilterSet).ok();
            }
            "volume" => {
                if let Some(volume) = number(&value) {
                    self.volume.send(volume).ok();
                }
            }
            _ => (),
        }
    }
}

fn set_property(mpv: &Mpv, name: &str, value: &Value) -> libmpv2::Result<()> {
    match value {
        Value::Flag(value) => mpv.set_property(name, *value),
        Value::Number(value) => mpv.set_property(name, *value),
        Value::Text(value) => mpv.set_property(name, value.as_str()),
    }
}

fn number(value: &Value) -> Option<f64> {
    match value {
        Value::Number(value) => Some(*value),
        Value::Text(value) => value.parse().ok().filter(|value: &f64| value.is_finite()),
        Value::Flag(_) => None,
    }
}

fn set_position(mpv: &Mpv, value: &Value) -> libmpv2::Result<()> {
    if let Some(value) = number(value) {
        let format = mpv.get_property::<String>("file-format");
        mpv.set_property("time-pos", position(format.as_deref().ok(), value))
    } else {
        set_property(mpv, "time-pos", value)
    }
}

fn position(format: Option<&str>, value: f64) -> f64 {
    if format == Some("hls") {
        value.max(0.5)
    } else {
        value
    }
}

fn video_output(text: &str) -> String {
    let mut list = Vec::new();
    let mut modern = None;
    let mut classic = None;
    for driver in text
        .split(',')
        .map(str::trim)
        .filter(|driver| !driver.is_empty())
    {
        let slot = match driver {
            "gpu-next" => Some(&mut modern),
            "gpu" => Some(&mut classic),
            _ => None,
        };
        if let Some(slot) = slot {
            if slot.is_some() {
                continue;
            }
            *slot = Some(list.len());
        }
        list.push(driver);
    }
    match (modern, classic) {
        (None, None) if list.is_empty() => return settings::VIDEO_OUTPUT.into(),
        (None, None) => list.extend(["gpu-next", "gpu"]),
        (Some(index), None) => list.insert(index + 1, "gpu"),
        (None, Some(index)) => list.insert(index + 1, "gpu-next"),
        (Some(_), Some(_)) => (),
    }
    format!("{},", list.join(","))
}
