//! Tells the streaming engine when the current playback is waiting for data.

use std::{
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};

use flume::{Receiver, RecvTimeoutError, Sender};
use libmpv2::Mpv;
use reqwest::{blocking::Client, redirect::Policy};

use crate::stremio_app::stremio_server::engine;

use super::{lock, readiness::Readiness};

const FIRST: Duration = Duration::from_millis(1500);
const AGAIN: Duration = Duration::from_secs(5);

pub(super) enum Message {
    Reset,
    Cache(bool),
    Pause(bool),
}

pub(super) fn start(mpv: Arc<Mpv>, readiness: Arc<Mutex<Readiness>>) -> Sender<Message> {
    let (sender, receiver) = flume::unbounded();
    thread::spawn(move || match client() {
        Ok(client) => run(&receiver, || check(&mpv, &readiness, &client)),
        Err(_) => eprintln!("Cannot create the streaming engine's playback client"),
    });
    sender
}

fn check(mpv: &Mpv, readiness: &Mutex<Readiness>, client: &Client) {
    let Some(entry) = lock(readiness).current_entry() else {
        return;
    };
    if mpv.get_property::<bool>("paused-for-cache") != Ok(true)
        || mpv.get_property::<bool>("pause") != Ok(false)
    {
        return;
    }
    if let Ok(path) = mpv.get_property::<String>("path") {
        if lock(readiness).current_entry() == Some(entry) {
            ask(client, &path);
        }
    }
}

fn client() -> reqwest::Result<Client> {
    Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(1))
        .build()
}

fn ask(client: &Client, path: &str) {
    if let Some(url) = engine::for_hungry(path) {
        client.get(url).send().ok();
    }
}

#[derive(Default)]
struct Schedule {
    next: Option<Instant>,
    paused: bool,
}

impl Schedule {
    fn receive(&mut self, message: Message, now: Instant) {
        match message {
            Message::Reset | Message::Cache(false) => self.next = None,
            Message::Cache(true) => {
                self.next.get_or_insert(now + FIRST);
            }
            Message::Pause(paused) => self.paused = paused,
        }
    }

    fn deadline(&self) -> Option<Instant> {
        self.next.filter(|_| !self.paused)
    }

    fn tick(&mut self, now: Instant, ask: impl FnOnce()) {
        if self.deadline().is_some_and(|deadline| now >= deadline) {
            self.next = Some(now + AGAIN);
            ask();
        }
    }
}

fn run(messages: &Receiver<Message>, mut ask: impl FnMut()) {
    let mut schedule = Schedule::default();
    loop {
        let message = match schedule.deadline() {
            Some(deadline) => messages.recv_deadline(deadline),
            None => messages.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        match message {
            Ok(message) => schedule.receive(message, Instant::now()),
            Err(RecvTimeoutError::Timeout) => schedule.tick(Instant::now(), &mut ask),
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
    };

    use crate::stremio_app::stremio_server::engine::{Engine, Settings};

    use super::*;

    #[test]
    fn asks_at_one_and_a_half_and_six_and_a_half_seconds() {
        let server = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let address = format!("http://{}", server.local_addr().unwrap());
        let settings = Settings::new(&address, &std::env::current_dir().unwrap()).unwrap();
        Engine::started(&address, &settings);
        let path = engine::for_player("http://127.0.0.1:1/test-film.mkv");
        let client = client().unwrap();
        let (sender, requests) = flume::unbounded();
        thread::spawn(move || {
            for stream in server.incoming().take(2) {
                let mut stream = stream.unwrap();
                stream
                    .set_read_timeout(Some(super::super::tests::WATCHDOG))
                    .unwrap();
                let mut request = String::new();
                BufReader::new(&stream).read_line(&mut request).unwrap();
                sender.send(request).unwrap();
                stream
                    .write_all(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n")
                    .unwrap();
            }
        });
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mut schedule = Schedule::default();
        let mut asked = Vec::new();
        assert_eq!(schedule.deadline(), None);
        schedule.receive(Message::Cache(true), at(0));
        for ms in [1499, 1500, 1501, 6499, 6500, 6501] {
            schedule.tick(at(ms), || {
                asked.push(ms);
                ask(&client, &path);
            });
        }
        schedule.receive(Message::Cache(false), at(6600));
        schedule.tick(at(11_500), || asked.push(11_500));
        assert_eq!(asked, [1500, 6500]);
        assert_eq!(schedule.deadline(), None);
        for _ in asked {
            let line = requests
                .recv_timeout(super::super::tests::WATCHDOG)
                .unwrap();
            assert!(line.starts_with("GET /noir_key="));
            assert_eq!(
                line.split_ascii_whitespace()
                    .nth(1)
                    .unwrap()
                    .split_once('?')
                    .unwrap()
                    .1,
                "hungry"
            );
        }
    }

    #[test]
    fn manual_pause_and_a_new_file_cancel_due_requests() {
        let now = Instant::now();
        let mut schedule = Schedule::default();
        schedule.receive(Message::Pause(true), now);
        schedule.receive(Message::Cache(true), now);
        assert_eq!(schedule.deadline(), None);
        schedule.tick(now + FIRST, || panic!("asked while paused"));
        schedule.receive(Message::Pause(false), now + FIRST);
        assert_eq!(schedule.deadline(), Some(now + FIRST));
        schedule.receive(Message::Reset, now + FIRST);
        schedule.tick(now + FIRST, || panic!("asked after a new file"));
        assert_eq!(schedule.deadline(), None);
    }
}
