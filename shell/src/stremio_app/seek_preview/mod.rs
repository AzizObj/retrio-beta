//! A small picture of the video for the place under the mouse on the seek bar.
//!
//! A hidden player keeps the video open and jumps to the closest picture that the video can start from, so a
//! picture reads as little as it can. Only one picture is made at a time, and only the last wish waits for it: the
//! mouse has moved on from the others. A picture asked for ahead of the mouse, or for the rest of the bar while the video
//! plays, waits until the player has the next seconds of the video, and stops as soon as another wish comes.
//! Torrents get none, because the streaming server would fetch those pieces before the ones that play.

mod hidden_player;
#[cfg(test)]
mod lab;

use crate::stremio_app::{
    page,
    stremio_server::{
        engine::{for_reading, is_video},
        is_torrent,
    },
};
use base64::Engine;
use flume::{Receiver, RecvTimeoutError, Sender};
use hidden_player::{HiddenPlayer, TooSlow};
use libmpv2::Mpv;
use serde::{Deserialize, Serialize};
use std::{
    sync::Arc,
    thread,
    time::{Duration, Instant},
};

/// The hidden player closes the video after this long without a wish, and gives back its memory.
const IDLE: Duration = Duration::from_secs(60);
/// How often a picture asked for ahead looks again whether the video has what it needs.
const WAIT: Duration = Duration::from_millis(250);
/// A picture that has begun is made to its end, though the mouse has moved on: it was asked for already, and the mouse
/// often comes back. Only one that takes longer than this gives way to a newer wish.
const FINISHES: Duration = Duration::from_secs(3);
/// The video is opened again after so many pictures in a row that did not come in time.
const MOST_MISSES: u32 = 2;

/// What the web UI asks for. `time` is in seconds. `video` comes back with the answer, so the web UI knows
/// that an answer that comes late is for a video that is not open any more.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Request {
    pub time: f64,
    pub video: u64,
    /// Asked for before the mouse gets there, so it gives way to any other wish and to the video itself.
    #[serde(default)]
    pub ahead: bool,
}

#[derive(Serialize)]
struct Answer {
    time: f64,
    video: u64,
    /// A JPEG picture as a data URL, or nothing when there can be none.
    image: Option<String>,
}

/// The part that the player talks to. The work is done by a thread of its own.
pub struct SeekPreview {
    requests: Sender<(String, Request)>,
}

impl SeekPreview {
    /// `player` is the one that plays the video, which always comes first.
    pub fn new(player: Arc<Mpv>, responses: Sender<String>) -> Self {
        let (requests, receiver) = flume::unbounded();
        thread::spawn(move || run(&player, &receiver, &responses));
        Self { requests }
    }

    /// `url` is the address of the video that the player opened.
    pub fn take(&self, url: String, request: Request) {
        self.requests.send((url, request)).ok();
    }
}

fn run(player: &Mpv, requests: &Receiver<(String, Request)>, responses: &Sender<String>) {
    let mut hidden: Option<HiddenPlayer> = None;
    let mut misses = 0;
    loop {
        let mut wish = match requests.recv_timeout(IDLE) {
            Ok(wish) => wish,
            Err(RecvTimeoutError::Timeout) => {
                hidden = None;
                continue;
            }
            Err(RecvTimeoutError::Disconnected) => break,
        };
        while let Ok(newer) = requests.try_recv() {
            wish = newer;
        }
        let (url, Request { time, video, ahead }) = wish;
        let shown = can_show(&url);
        if shown && ahead && !wait_for_video(player, requests, &mut hidden) {
            continue;
        }
        // The person may have left the video while this waited. Its server is not asked for anything any more.
        let path = player.get_property::<String>("path");
        if shown && !path.is_ok_and(|path| is_video(&path, &url)) {
            continue;
        }
        let began = Instant::now();
        let replaced = || began.elapsed() > FINISHES && !requests.is_empty();
        let image = if shown {
            match picture(&mut hidden, &url, time, replaced) {
                Ok(Some(bytes)) => {
                    misses = 0;
                    Some(bytes)
                }
                // A newer wish waits, and it is the one that counts.
                Ok(None) => continue,
                Err(error) => {
                    eprintln!("Cannot take a picture for the seek bar: {error:#}");
                    misses += 1;
                    if !error.is::<TooSlow>() || misses >= MOST_MISSES {
                        // The next wish opens the video again.
                        hidden = None;
                        misses = 0;
                    }
                    None
                }
            }
        } else {
            None
        };
        let answer = Answer {
            time,
            video,
            image: image.map(|bytes| {
                let data = base64::engine::general_purpose::STANDARD.encode(bytes);
                format!("data:image/jpeg;base64,{data}")
            }),
        };
        let message = page::message("seek-preview", answer);
        if responses.send(message).is_err() {
            break;
        }
    }
}

/// The hidden player opens the video the first time, and again when another one plays.
fn picture(
    hidden: &mut Option<HiddenPlayer>,
    url: &str,
    time: f64,
    replaced: impl Fn() -> bool,
) -> anyhow::Result<Option<Vec<u8>>> {
    let url = for_reading(url);
    if hidden.as_ref().map(HiddenPlayer::url) != Some(url.as_ref()) {
        *hidden = None;
        *hidden = Some(HiddenPlayer::open(&url, time)?);
    }
    match hidden {
        Some(hidden) => hidden.picture(time, replaced),
        None => Ok(None),
    }
}

/// False when a newer wish came while it waited for the video. The hidden player doesn't wait along for long.
fn wait_for_video(
    player: &Mpv,
    requests: &Receiver<(String, Request)>,
    hidden: &mut Option<HiddenPlayer>,
) -> bool {
    let began = Instant::now();
    while !network_is_free(player) {
        if !requests.is_empty() || requests.is_disconnected() {
            return false;
        }
        if began.elapsed() > IDLE {
            *hidden = None;
        }
        thread::sleep(WAIT);
    }
    requests.is_empty()
}

/// A video from the network has the next seconds that it needs and reads nothing more for now. A video on this
/// computer never waits for the network.
fn network_is_free(player: &Mpv) -> bool {
    let flag = |name: &str| player.get_property::<bool>(name).ok();
    flag("demuxer-via-network") != Some(true)
        || (flag("paused-for-cache") != Some(true) && flag("demuxer-cache-idle") == Some(true))
}

/// Everything but a torrent of the streaming server, which keeps its pieces for the place that plays.
fn can_show(url: &str) -> bool {
    !url.is_empty() && !is_torrent(url)
}

#[cfg(test)]
mod tests {
    use super::{can_show, is_torrent};

    #[test]
    fn knows_a_torrent_of_the_streaming_server() {
        let hash = "0123456789abcdef0123456789ABCDEF01234567";
        assert!(is_torrent(&format!("http://127.0.0.1:11470/{hash}/0")));
        assert!(is_torrent(&format!("http://localhost:11471/{hash}/3?tr=x")));
        assert!(is_torrent(&format!("https://192.0.2.10:12470/{hash}/-1")));
        assert!(!is_torrent(&format!("https://example.com/{hash}/film.mkv")));
        assert!(!is_torrent(&format!("https://example.com/film/{hash}/0")));
    }

    #[test]
    fn shows_the_other_sources() {
        assert!(can_show("https://example.com/video.mkv"));
        assert!(can_show(
            "http://127.0.0.1:11470/proxy/d=https%3A%2F%2Fexample.com/video.mkv"
        ));
        assert!(can_show("C:\\Videos\\episode.mkv"));
        assert!(!can_show(""));
    }
}
