//! Watches mpv properties and relays playback events to the page and the other workers.

use std::{
    collections::hash_map::DefaultHasher,
    hash::{Hash, Hasher},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
};

use flume::Sender;
use libmpv2::Mpv;
use libmpv2_sys as sys;

use super::{
    hungry, lock,
    messages::{self, End, Failure, Kind},
    mpv_api::{self, Event, Property},
    readiness::Readiness,
    screen, subtitles,
};

const AUDIO_DEVICES: u64 = 1;
const CACHE_PAUSE: u64 = 2;
const MANUAL_PAUSE: u64 = 3;
const RELOAD_AUDIO: u64 = 4;

pub(super) struct Events {
    client: Arc<Mpv>,
    stopped: Arc<AtomicBool>,
}

pub(super) struct Outputs {
    pub page: Sender<String>,
    pub readiness: Arc<Mutex<Readiness>>,
    pub screen: Sender<screen::Message>,
    pub subtitles: Sender<subtitles::Message>,
    pub hungry: Sender<hungry::Message>,
}

impl Events {
    pub fn start(client: Mpv, outputs: Outputs) -> Self {
        let client = Arc::new(client);
        let stopped = Arc::new(AtomicBool::new(false));
        observe(&client, AUDIO_DEVICES, "audio-device-list", None);
        observe(&client, CACHE_PAUSE, "paused-for-cache", Some(Kind::Flag));
        observe(&client, MANUAL_PAUSE, "pause", Some(Kind::Flag));
        let reader = Arc::clone(&client);
        let stop = Arc::clone(&stopped);
        thread::spawn(move || listen(&reader, &stop, &outputs));
        Self { client, stopped }
    }

    pub fn watch(&self, name: &str, kind: Kind) {
        let id = property_id(name);
        if let Err(code) = mpv_api::unobserve(&self.client, id) {
            eprintln!("Cannot stop watching mpv property {name}: {code}");
        }
        observe(&self.client, id, name, Some(kind));
    }
}

impl Drop for Events {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::Release);
        mpv_api::wake(&self.client);
    }
}

fn property_id(name: &str) -> u64 {
    let mut hash = DefaultHasher::new();
    name.hash(&mut hash);
    hash.finish() | (1 << 63)
}

fn observe(mpv: &Mpv, id: u64, name: &str, kind: Option<Kind>) {
    if let Err(code) = mpv_api::observe(mpv, id, name, kind) {
        eprintln!("Cannot observe mpv property {name}: {code}");
    }
}

fn listen(mpv: &Mpv, stopped: &AtomicBool, outputs: &Outputs) {
    let mut devices_seen = false;
    while !stopped.load(Ordering::Acquire) {
        match mpv_api::wait(mpv, -1.0) {
            Event::Shutdown => break,
            Event::Start(entry) => outputs.start(entry),
            Event::End(end) => outputs.end(end),
            Event::Loaded => outputs.loaded(),
            Event::Restart => {
                if let Some(number) = lock(&outputs.readiness).restart() {
                    outputs.page.send(messages::video_ready(number, true)).ok();
                }
            }
            Event::Property(AUDIO_DEVICES, _, _) => {
                if devices_seen && mpv.get_property::<String>("current-ao").as_deref() == Ok("null")
                {
                    if let Err(code) = mpv_api::command_async(mpv, RELOAD_AUDIO, &["ao-reload"]) {
                        eprintln!("Cannot request an mpv audio reload: {code}");
                    }
                }
                devices_seen = true;
            }
            Event::Reply(RELOAD_AUDIO, code) if code < 0 => {
                eprintln!("Cannot reload mpv audio: {code}")
            }
            Event::Property(CACHE_PAUSE, _, value) => {
                outputs.cache(matches!(value, Some(Property::Flag(true))))
            }
            Event::Property(MANUAL_PAUSE, _, value) => {
                outputs
                    .hungry
                    .send(hungry::Message::Pause(matches!(
                        value,
                        Some(Property::Flag(true))
                    )))
                    .ok();
            }
            Event::Property(_, name, value) => report_property(&outputs.page, &name, value),
            Event::Overflow => outputs.overflow(mpv),
            _ => (),
        }
    }
    outputs.hungry.send(hungry::Message::Reset).ok();
}

impl Outputs {
    fn start(&self, entry: i64) {
        let mut state = lock(&self.readiness);
        self.hungry.send(hungry::Message::Reset).ok();
        if let Some(number) = state.start(entry) {
            self.screen.send(screen::Message::Video(number, true)).ok();
        }
    }

    fn loaded(&self) {
        if let Some(number) = lock(&self.readiness).loaded() {
            self.subtitles_loaded(number);
            self.screen.send(screen::Message::Video(number, true)).ok();
        }
    }

    fn subtitles_loaded(&self, number: u64) {
        self.subtitles.send(subtitles::Message::Loaded(number)).ok();
    }

    fn overflow(&self, mpv: &Mpv) {
        eprintln!("mpv's player event queue overflowed");
        let mut state = lock(&self.readiness);
        let Some(entry) = mpv_api::playing_entry(mpv) else {
            return;
        };
        let has_picture = mpv.get_property::<f64>("time-pos").is_ok();
        // Playback can switch entries between these property reads.
        if mpv_api::playing_entry(mpv) != Some(entry) {
            return;
        }
        if let Some(number) = state.recover(entry, has_picture) {
            self.screen.send(screen::Message::Video(number, true)).ok();
            if has_picture {
                self.subtitles_loaded(number);
                if let Some(number) = state.restart() {
                    self.page.send(messages::video_ready(number, true)).ok();
                }
            }
        }
    }

    fn cache(&self, hungry: bool) {
        if lock(&self.readiness).current().is_some() {
            self.hungry.send(hungry::Message::Cache(hungry)).ok();
        }
    }

    fn end(&self, end: sys::mpv_event_end_file) {
        let mut state = lock(&self.readiness);
        let number = state.end(
            end.playlist_entry_id,
            end.playlist_insert_id,
            end.playlist_insert_num_entries,
        );
        if let Some(number) = number {
            self.subtitles
                .send(subtitles::Message::Unloaded(number))
                .ok();
            self.screen.send(screen::Message::Video(number, false)).ok();
            self.hungry.send(hungry::Message::Reset).ok();
        }
        let reason = end_reason(end.reason);
        if reason == End::Failed && number.is_none() {
            eprintln!("mpv playback failed for an older file: {}", end.error);
            return;
        }
        let failure = if reason == End::Failed {
            failure(end.error)
        } else {
            None
        };
        if end.error < 0 && failure.is_none() {
            eprintln!("mpv playback failed: {}", end.error);
        }
        if let Some(failure) = failure {
            self.page.send(messages::failed(failure)).ok();
        } else {
            self.page.send(messages::ended(reason)).ok();
        }
    }
}

fn report_property(page: &Sender<String>, name: &str, value: Option<Property>) {
    if let Some(value) = value {
        if let Some(message) = messages::changed(name, value.change()) {
            page.send(message).ok();
        } else {
            eprintln!("Cannot report mpv property {name}");
        }
    }
}

fn end_reason(reason: sys::mpv_end_file_reason) -> End {
    use sys::{
        mpv_end_file_reason_MPV_END_FILE_REASON_EOF as EOF,
        mpv_end_file_reason_MPV_END_FILE_REASON_ERROR as ERROR,
        mpv_end_file_reason_MPV_END_FILE_REASON_QUIT as QUIT,
        mpv_end_file_reason_MPV_END_FILE_REASON_REDIRECT as REDIRECT,
        mpv_end_file_reason_MPV_END_FILE_REASON_STOP as STOP,
    };
    match reason {
        EOF => End::Finished,
        STOP => End::Stopped,
        REDIRECT => End::Redirected,
        ERROR => End::Failed,
        QUIT => End::Quit,
        _ => End::Other,
    }
}

fn failure(error: i32) -> Option<Failure> {
    use sys::{
        mpv_error_MPV_ERROR_AO_INIT_FAILED as AO_INIT_FAILED,
        mpv_error_MPV_ERROR_LOADING_FAILED as LOADING_FAILED,
        mpv_error_MPV_ERROR_NOTHING_TO_PLAY as NOTHING_TO_PLAY,
        mpv_error_MPV_ERROR_UNKNOWN_FORMAT as UNKNOWN_FORMAT,
        mpv_error_MPV_ERROR_VO_INIT_FAILED as VO_INIT_FAILED,
    };
    match error {
        LOADING_FAILED | AO_INIT_FAILED | VO_INIT_FAILED | NOTHING_TO_PLAY => {
            Some(Failure::NotLoaded)
        }
        UNKNOWN_FORMAT => Some(Failure::NotSupported),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use std::time::Instant;

    use flume::Receiver;
    use serde_json::{json, Value};

    use super::{
        super::tests::{headless, Film, WATCHDOG},
        *,
    };

    fn outputs() -> (Outputs, Receiver<String>) {
        let (page, replies) = flume::unbounded();
        (
            Outputs {
                page,
                readiness: Arc::default(),
                screen: flume::unbounded().0,
                subtitles: flume::unbounded().0,
                hungry: flume::unbounded().0,
            },
            replies,
        )
    }

    #[test]
    fn repeated_watches_leave_one_subscription_and_forward_the_latest_value() {
        let mpv = headless();
        let (outputs, replies) = outputs();
        let reader = Events::start(mpv.create_client(None).unwrap(), outputs);
        let watch = || reader.watch("keepaspect", Kind::Flag);
        let next = || {
            let text = replies.recv_timeout(WATCHDOG).unwrap();
            let event: Value = serde_json::from_str(&text).unwrap();
            assert_eq!(event["args"][0], "mpv-prop-change");
            assert_eq!(event["args"][1]["name"], "keepaspect");
            event["args"][1]["data"].clone()
        };
        watch();
        assert_eq!(next(), json!(true));
        for _ in 0..8 {
            watch();
            assert_eq!(next(), json!(true));
        }
        mpv.set_property("keepaspect", false).unwrap();
        assert_eq!(next(), json!(false));
        assert_eq!(
            mpv_api::unobserve(&reader.client, property_id("keepaspect")),
            Ok(1)
        );
        assert!(replies.is_empty());
    }

    #[test]
    fn overflow_recovers_the_latest_film_from_mpv_and_reports_it_once() {
        let film = Film::new();
        let mpv = headless();
        let events = mpv.create_client(None).unwrap();
        let entry = mpv_api::load(&mpv, film.path.to_str().unwrap(), None).unwrap();
        let deadline = Instant::now() + WATCHDOG;
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            assert!(!remaining.is_zero(), "mpv did not finish loading the film");
            if matches!(
                mpv_api::wait(&events, remaining.as_secs_f64()),
                Event::Restart
            ) {
                break;
            }
        }

        let (outputs, replies) = outputs();
        {
            let mut state = lock(&outputs.readiness);
            state.begin();
            state.opened(entry + 1);
        }
        outputs.overflow(&mpv);
        assert!(replies.is_empty());
        {
            let mut state = lock(&outputs.readiness);
            state.begin();
            state.opened(entry);
        }
        // Simulate losing StartFile, FileLoaded and PlaybackRestart on the player's event client.
        outputs.overflow(&mpv);
        assert_eq!(replies.try_recv().unwrap(), messages::video_ready(2, true));
        assert_eq!(lock(&outputs.readiness).current_entry(), Some(entry));
        outputs.overflow(&mpv);
        assert!(replies.is_empty());
    }

    #[test]
    fn old_errors_are_silent_but_old_stops_and_current_errors_reach_the_page() {
        use sys::{
            mpv_end_file_reason_MPV_END_FILE_REASON_ERROR as ERROR,
            mpv_end_file_reason_MPV_END_FILE_REASON_STOP as STOP,
            mpv_error_MPV_ERROR_GENERIC as GENERIC,
            mpv_error_MPV_ERROR_LOADING_FAILED as LOADING_FAILED,
        };

        let (outputs, replies) = outputs();
        {
            let mut state = lock(&outputs.readiness);
            state.begin();
            state.opened(1);
            state.start(1);
            state.begin();
            state.opened(2);
        }
        let end = |entry, reason, error| {
            outputs.end(sys::mpv_event_end_file {
                reason,
                error,
                playlist_entry_id: entry,
                playlist_insert_id: 0,
                playlist_insert_num_entries: 0,
            });
        };
        end(1, ERROR, LOADING_FAILED);
        end(1, ERROR, GENERIC);
        end(1, STOP, 0);
        end(2, ERROR, LOADING_FAILED);
        assert_eq!(
            replies.drain().collect::<Vec<_>>(),
            [
                messages::ended(End::Stopped),
                messages::failed(Failure::NotLoaded)
            ]
        );
    }
}
