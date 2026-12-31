//! Exercises the page request path with an isolated, headless mpv and local media.

mod load_order;

use std::{
    fs::{self, File},
    io::Write,
    net::TcpListener,
    path::{Path, PathBuf},
    thread,
    time::{Duration, Instant},
};

use serde_json::{json, Value as Json};
use uuid::Uuid;

use super::*;

pub(super) const WATCHDOG: Duration = Duration::from_secs(45);

pub(super) fn headless() -> Arc<Mpv> {
    Arc::new(
        Mpv::with_initializer(|init| {
            for (name, value) in [
                ("vo", "null"),
                ("ao", "null"),
                ("pause", "yes"),
                ("autoload-files", "no"),
                ("msg-level", "all=no"),
            ] {
                init.set_option(name, value)?;
            }
            Ok(())
        })
        .unwrap(),
    )
}

struct TestPlayer {
    mpv: Arc<Mpv>,
    requests: Sender<String>,
    replies: Receiver<String>,
    done: Receiver<()>,
}

impl TestPlayer {
    fn start() -> Self {
        Self::with_mpv(headless())
    }

    fn with_mpv(mpv: Arc<Mpv>) -> Self {
        let (requests, incoming) = flume::unbounded();
        let (outgoing, replies) = flume::unbounded();
        let (finished, done) = flume::bounded(1);
        let worker = Some(Arc::clone(&mpv));
        thread::spawn(move || {
            run(worker, 0, &incoming, &outgoing);
            finished.send(()).ok();
        });
        Self {
            mpv,
            requests,
            replies,
            done,
        }
    }

    fn request(&self, name: &str, args: Json) {
        self.requests.send(json!([name, args]).to_string()).unwrap();
    }

    fn open(&self, file: &Path) {
        self.request("mpv-command", json!(["loadfile", file]));
    }

    fn next(&self, name: &str) -> Json {
        let deadline = Instant::now() + WATCHDOG;
        loop {
            let text = self
                .replies
                .recv_deadline(deadline)
                .unwrap_or_else(|error| panic!("waiting for {}: {}", name, error));
            let event: Json = serde_json::from_str(&text).unwrap();
            if event["args"][0] == name {
                return event["args"][1].clone();
            }
            assert_ne!(event["args"][1]["reason"], "error", "{text}");
        }
    }

    fn ready(&self, number: u64) {
        let next = || self.next("mpv-event-video-ready");
        assert_eq!(next(), json!({"loadId": number, "ready": false}));
        assert_eq!(next(), json!({"loadId": number, "ready": true}));
    }

    fn finish(self) {
        drop(self.requests);
        self.done.recv_timeout(WATCHDOG).unwrap();
    }
}

pub(super) struct Film {
    pub path: PathBuf,
    playlist: PathBuf,
    folder: PathBuf,
}

impl Film {
    pub fn new() -> Self {
        let folder = std::env::current_dir()
            .unwrap()
            .join("target")
            .join(format!("player-test-{}", Uuid::new_v4()));
        fs::create_dir(&folder).unwrap();
        let path = folder.join("film.y4m");
        let playlist = folder.join("playlist.m3u");
        let mut file = File::create(&path).unwrap();
        file.write_all(b"YUV4MPEG2 W16 H16 F10:1 Ip A1:1 C420jpeg\n")
            .unwrap();
        for _ in 0..30 {
            file.write_all(b"FRAME\n").unwrap();
            file.write_all(&[128; 16 * 16 * 3 / 2]).unwrap();
        }
        fs::write(&playlist, "#EXTM3U\nfilm.y4m\n").unwrap();
        Self {
            path,
            playlist,
            folder,
        }
    }

    fn hls(&self) -> PathBuf {
        let playlist = self.folder.join("stream.m3u8");
        let mut audio = File::create(self.folder.join("silence.mp3")).unwrap();
        let mut frame = [0; 417];
        // A 128 kbit/s MPEG-1 Layer III frame at 44.1 kHz with empty audio granules.
        frame[..4].copy_from_slice(&[0xff, 0xfb, 0x90, 0x00]);
        for _ in 0..100 {
            audio.write_all(&frame).unwrap();
        }
        fs::write(
            &playlist,
            "#EXTM3U\n#EXT-X-TARGETDURATION:3\n#EXTINF:2.61,\nsilence.mp3\n#EXT-X-ENDLIST\n",
        )
        .unwrap();
        playlist
    }
}

impl Drop for Film {
    fn drop(&mut self) {
        fs::remove_file(self.folder.join("stream.m3u8")).ok();
        fs::remove_file(self.folder.join("silence.mp3")).ok();
        fs::remove_file(&self.playlist).ok();
        fs::remove_file(&self.path).ok();
        fs::remove_dir(&self.folder).ok();
    }
}

#[test]
fn a_missing_file_reports_a_critical_load_failure() {
    let film = Film::new();
    let player = TestPlayer::start();
    player.open(&film.folder.join("missing.y4m"));
    assert_eq!(
        player.next("mpv-event-video-ready"),
        json!({"loadId": 1, "ready": false})
    );
    let end = player.next("mpv-event-ended");
    assert_eq!(end["reason"], "error");
    assert_eq!(end["error"]["code"], 3);
    assert_eq!(end["error"]["critical"], true);
    player.finish();
}

#[test]
fn playlist_redirect_gets_ready_under_the_original_open_number() {
    let film = Film::new();
    let player = TestPlayer::start();
    player.open(&film.playlist);
    player.ready(1);
    player.request("mpv-command", json!(["stop"]));
    assert_eq!(
        player.next("mpv-event-video-ready"),
        json!({"loadId": 2, "ready": false})
    );
    player.finish();
}

#[test]
fn open_applies_the_page_start_position() {
    let film = Film::new();
    let player = TestPlayer::start();
    player.request(
        "mpv-command",
        json!(["loadfile", film.path, "replace", "-1", "start=+1.5"]),
    );
    player.ready(1);
    let position = player.mpv.get_property::<f64>("time-pos").unwrap();
    assert!(
        (1.49..=1.55).contains(&position),
        "position was {}",
        position
    );
    player.request("mpv-command", json!(["stop"]));
    assert_eq!(player.next("mpv-event-ended")["reason"], "stop");
    player.finish();
}

#[test]
fn unavailable_mpv_sends_the_version_once_then_answers_open_and_close() {
    let (send, requests) = flume::unbounded();
    let (responses, receive) = flume::unbounded();
    let worker = thread::spawn(move || run(None, 0, &requests, &responses));
    let watch = |property| {
        send.send(json!(["mpv-observe-prop", property]).to_string())
            .unwrap()
    };
    watch("pause");
    watch("mpv-version");
    let version = receive.recv_timeout(WATCHDOG).unwrap();
    assert_eq!(
        serde_json::from_str::<Json>(&version).unwrap()["args"],
        json!(["mpv-prop-change", {"name": "mpv-version", "data": "0"}])
    );
    watch("mpv-version");
    send.send(json!(["mpv-command", ["loadfile", "C:/film.mkv"]]).to_string())
        .unwrap();
    send.send(json!(["mpv-command", ["stop"]]).to_string())
        .unwrap();
    drop(send);
    worker.join().unwrap();
    assert_eq!(
        receive.drain().collect::<Vec<_>>(),
        [
            messages::video_ready(1, false),
            messages::failed(Failure::NotLoaded),
            messages::video_ready(2, false),
        ]
    );
}

#[test]
fn a_hanging_subtitle_does_not_hold_up_the_next_film() {
    let film = Film::new();
    let player = TestPlayer::start();
    player.open(&film.path);
    player.ready(1);

    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let address = format!("http://{}/subtitle.srt", listener.local_addr().unwrap());
    let (accepted, connection) = flume::bounded(1);
    let timeout = WATCHDOG.as_secs_f64() * 4.0;
    // mpv's HTTP read timeout must be longer than the test's deadlock watchdog.
    player.mpv.set_property("network-timeout", timeout).unwrap();
    player
        .mpv
        .set_property("stream-lavf-o", "reconnect=0")
        .unwrap();
    thread::spawn(move || {
        accepted.send(listener.accept()).ok();
    });
    player.request(
        "mpv-command",
        json!(["sub-add", address, "auto", "Old film", "en"]),
    );
    let (stream, _) = connection.recv_timeout(WATCHDOG).unwrap().unwrap();
    player.request("mpv-observe-prop", json!("pause"));
    player.request("mpv-set-prop", json!(["pause", true]));
    player.request(
        "mpv-command",
        json!(["sub-add", subtitle(), "auto", "Queued for old film", "en"]),
    );
    player.open(&film.playlist);
    player.request(
        "mpv-command",
        json!(["sub-add", subtitle(), "auto", "New film", "en"]),
    );
    player.ready(2);
    player.request("mpv-observe-prop", json!("track-list"));

    let deadline = Instant::now() + WATCHDOG;
    let tracks = loop {
        let text = player.replies.recv_deadline(deadline).unwrap();
        let event: Json = serde_json::from_str(&text).unwrap();
        let data = &event["args"][1]["data"];
        if let Some(tracks) = data
            .as_array()
            .filter(|tracks| tracks.iter().any(|track| track["title"] == "New film"))
        {
            break tracks.clone();
        }
    };
    assert_eq!(
        tracks.iter().filter(|track| track["type"] == "sub").count(),
        1
    );
    drop(stream);
    player.finish();
}

fn subtitle() -> &'static str {
    "memory://[Script Info]\nScriptType: v4.00+\n[V4+ Styles]\n[Events]\n\
     Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n\
     Dialogue: 0,0:00:00.00,0:00:02.00,Default,,0,0,0,,A subtitle\n"
}

#[test]
fn hls_seeks_have_a_half_second_floor() {
    for (format, seconds, expected) in [
        (Some("hls"), -1.0, 0.5),
        (Some("hls"), 0.0, 0.5),
        (Some("hls"), 0.499, 0.5),
        (Some("hls"), 0.5, 0.5),
        (Some("hls"), 5.0, 5.0),
        (Some("matroska"), 0.1, 0.1),
        (None, 0.0, 0.0),
    ] {
        assert_eq!(position(format, seconds), expected);
    }
}

#[test]
fn a_page_seek_to_zero_on_real_hls_lands_at_half_a_second() {
    let film = Film::new();
    let playlist = film.hls();
    let player = TestPlayer::start();
    player.open(&playlist);
    player.ready(1);
    assert_eq!(
        player.mpv.get_property::<String>("file-format").unwrap(),
        "hls"
    );

    let events = player.mpv.create_client(None).unwrap();
    player.request("mpv-set-prop", json!(["time-pos", 0.0]));
    let deadline = Instant::now() + WATCHDOG;
    while !matches!(
        mpv_api::wait(
            &events,
            deadline
                .saturating_duration_since(Instant::now())
                .as_secs_f64()
        ),
        mpv_api::Event::Restart
    ) {
        assert!(Instant::now() < deadline, "mpv did not complete the seek");
    }
    let position = player.mpv.get_property::<f64>("time-pos").unwrap();
    assert!(
        (0.49..=0.55).contains(&position),
        "position was {}",
        position
    );
    player.request("mpv-command", json!(["stop"]));
    assert_eq!(player.next("mpv-event-ended")["reason"], "stop");
    player.finish();
}

#[test]
fn video_output_keeps_the_first_gpu_choice_and_has_a_fallback() {
    for (input, expected) in [
        ("", "gpu-next,gpu,"),
        (",,", "gpu-next,gpu,"),
        ("gpu", "gpu,gpu-next,"),
        ("gpu-next,", "gpu-next,gpu,"),
        ("gpu,open, gpu-next,gpu,", "gpu,open,gpu-next,"),
        ("other", "other,gpu-next,gpu,"),
        ("other, gpu,next", "other,gpu,gpu-next,next,"),
    ] {
        assert_eq!(video_output(input), expected);
    }
}
