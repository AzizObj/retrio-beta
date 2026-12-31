//! Queues subtitle commands and drains the cancelled command before changing films.

use std::{collections::VecDeque, ptr, thread};

use flume::{Receiver, Sender};
use libmpv2::Mpv;

use super::mpv_api::{self, Event};

pub(super) enum Command {
    Add {
        address: String,
        title: String,
        language: String,
    },
    Remove(u64),
}

impl Command {
    fn submit(self, mpv: &Mpv, id: u64) -> Result<(), i32> {
        match self {
            Self::Add {
                address,
                title,
                language,
            } => mpv_api::command_async(mpv, id, &["sub-add", &address, "auto", &title, &language]),
            Self::Remove(track) => {
                mpv_api::command_async(mpv, id, &["sub-remove", &track.to_string()])
            }
        }
    }
}

pub(super) enum Message {
    Reset(u64, Sender<()>),
    Loaded(u64),
    Unloaded(u64),
    Command(Command),
    Shutdown,
}

pub(super) struct Subtitles(Sender<Message>);

impl Subtitles {
    pub fn start(mut client: Mpv) -> Self {
        let (sender, receiver) = flume::unbounded();
        let (wake, wakeups) = flume::bounded(1);
        client.set_wakeup_callback(move || {
            wake.try_send(()).ok();
        });
        thread::spawn(move || run(&Client(client), &receiver, &wakeups));
        Self(sender)
    }

    pub fn events(&self) -> Sender<Message> {
        self.0.clone()
    }

    pub fn reset(&self, number: u64) -> bool {
        let (done, reply) = flume::bounded(1);
        self.0.send(Message::Reset(number, done)).is_ok() && reply.recv().is_ok()
    }

    pub fn queue(&self, command: Command) {
        self.0.send(Message::Command(command)).ok();
    }
}

impl Drop for Subtitles {
    fn drop(&mut self) {
        self.0.send(Message::Shutdown).ok();
    }
}

struct Client(Mpv);

impl Drop for Client {
    fn drop(&mut self) {
        // Unregister before the crate frees the callback closure in Mpv::drop.
        unsafe { libmpv2_sys::mpv_set_wakeup_callback(self.0.ctx.as_ptr(), None, ptr::null_mut()) };
    }
}

#[derive(Default)]
struct Queue {
    number: u64,
    loaded: bool,
    waiting: VecDeque<Command>,
    next: u64,
    running: Option<u64>,
    reset: Option<Sender<()>>,
    closing: bool,
}

impl Queue {
    fn receive(&mut self, mpv: &Mpv, message: Message) {
        match message {
            Message::Reset(number, done) => {
                self.number = number;
                self.reset = Some(done);
                self.cancel(mpv);
            }
            Message::Loaded(number) if number == self.number => self.loaded = true,
            Message::Unloaded(number) if number == self.number => self.loaded = false,
            Message::Command(command) => self.waiting.push_back(command),
            Message::Shutdown => {
                self.closing = true;
                self.cancel(mpv);
            }
            Message::Loaded(_) | Message::Unloaded(_) => (),
        }
    }

    fn cancel(&mut self, mpv: &Mpv) {
        self.loaded = false;
        self.waiting.clear();
        if let Some(id) = self.running {
            mpv_api::abort(mpv, id);
        }
    }

    fn events(&mut self, mpv: &Mpv) -> bool {
        loop {
            match mpv_api::wait(mpv, 0.0) {
                Event::None => return true,
                Event::Shutdown => return false,
                Event::Reply(id, code) if self.running == Some(id) => {
                    self.running = None;
                    if code < 0 && self.reset.is_none() && !self.closing {
                        eprintln!("mpv subtitle command failed: {code}");
                    }
                }
                _ => (),
            }
        }
    }

    fn advance(&mut self, mpv: &Mpv) -> bool {
        if self.running.is_some() {
            return true;
        }
        if let Some(done) = self.reset.take() {
            done.send(()).ok();
        }
        if self.closing {
            return false;
        }
        while self.loaded {
            let Some(command) = self.waiting.pop_front() else {
                break;
            };
            self.next += 1;
            match command.submit(mpv, self.next) {
                Ok(()) => {
                    self.running = Some(self.next);
                    break;
                }
                Err(code) => eprintln!("Cannot queue an mpv subtitle command: {code}"),
            }
        }
        true
    }
}

fn run(client: &Client, requests: &Receiver<Message>, wakeups: &Receiver<()>) {
    let mpv = &client.0;
    let mut queue = Queue::default();
    loop {
        while let Ok(message) = requests.try_recv() {
            queue.receive(mpv, message);
        }
        if !queue.events(mpv) || !queue.advance(mpv) {
            break;
        }
        if queue.closing {
            if wakeups.recv().is_err() {
                break;
            }
        } else {
            let request = flume::Selector::new()
                .recv(wakeups, |_| None)
                .recv(requests, Some)
                .wait();
            match request {
                Some(Ok(message)) => queue.receive(mpv, message),
                Some(Err(_)) => queue.receive(mpv, Message::Shutdown),
                None => (),
            }
        }
    }
}
