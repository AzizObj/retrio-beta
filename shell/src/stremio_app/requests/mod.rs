//! Reads page calls and dispatches them to the window, the player, and workers.

mod routing;
mod work;

use std::{
    path::PathBuf,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    thread,
};

use flume::{Receiver, Sender};
use libmpv2::Mpv;
use native_windows_gui as nwg;
use serde_json::Value;

use super::{
    discord::DiscordRpc, page, ready_film::ReadyFilm, start_watch, subtitle_sync::SubtitleSync,
};
use routing::{Action, Discord};
pub(super) use work::{Work, Workers, MPV_SELECTED};

pub(super) enum WindowRequest {
    Ready,
    HideSplash,
    LoadFailed(String),
    PageLost { all: bool },
    ScreensChanged,
    AppError(Value),
    Quit,
    Focus,
    FullScreen(bool),
    MiniPlayer(bool),
    Scale(u64),
    CacheFolder(page::FolderRequest),
    MpvConfig(u64),
    SyncFolder,
    Open(Option<String>),
    MediaRead(u64, String),
    Watch(start_watch::Event),
}

#[derive(Clone)]
pub(super) struct Queue {
    pub send: Sender<WindowRequest>,
    pub wake: nwg::NoticeSender,
}

impl Queue {
    pub fn push(&self, request: WindowRequest) -> bool {
        if self.send.send(request).is_err() {
            return false;
        }
        self.wake.notice();
        true
    }
}

pub(super) type LocalServer = Arc<Mutex<Option<String>>>;
pub(super) type UpdateFile = Arc<Mutex<Option<PathBuf>>>;

pub(super) fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(super) fn spawn(
    name: &'static str,
    task: impl FnOnce() + Send + 'static,
) -> std::io::Result<()> {
    thread::Builder::new()
        .name(name.into())
        .spawn(task)
        .map(|_| ())
}

pub(super) fn start(
    incoming: Receiver<String>,
    outgoing: Sender<String>,
    player: Sender<String>,
    mpv: Option<Arc<Mpv>>,
    window: Queue,
    workers: Workers,
) -> std::io::Result<()> {
    spawn("page requests", move || {
        let send = {
            let outgoing = outgoing.clone();
            move |event: &str, value| {
                outgoing.send(page::message(event, value)).ok();
            }
        };
        let sync = SubtitleSync::new(send.clone(), mpv);
        let mut film = ReadyFilm::new(send);
        let discord = DiscordRpc::new(outgoing.clone());
        while let Ok(text) = incoming.recv() {
            match routing::read(&text) {
                Some(Action::Window(request)) => {
                    if !window.push(request) {
                        break;
                    }
                }
                Some(Action::Work(work)) => workers.send(work),
                Some(Action::Player(request)) => {
                    player.send(request).ok();
                }
                Some(Action::SubtitleSync(value)) => sync.start(value.as_ref()),
                Some(Action::CancelSubtitleSync) => sync.cancel(),
                Some(Action::PrepareFilm(value)) => film.prepare(value.as_ref()),
                Some(Action::Discord(action)) => handle_discord(action, &discord, &outgoing),
                None => {}
            }
        }
    })
}

fn handle_discord(action: Discord, discord: &DiscordRpc, outgoing: &Sender<String>) {
    let disconnect = matches!(&action, Discord::Disconnect);
    let connect = matches!(&action, Discord::Connect);
    let result = match action {
        Discord::Connect => discord.connect(),
        Discord::Disconnect => discord.disconnect(),
        Discord::Clear => discord.clear_activity(),
        Discord::Set(activity) => discord.set_activity(
            activity.state.as_deref().unwrap_or_default(),
            activity.details.as_deref().unwrap_or_default(),
            activity.image.as_deref(),
            activity.start_timestamp,
            activity.end_timestamp,
        ),
    };
    if disconnect || (connect && result.is_err()) {
        outgoing.send(page::discord_status(false)).ok();
    }
    if let Err(error) = result {
        eprintln!("Could not send a Discord request: {error}");
    }
}
