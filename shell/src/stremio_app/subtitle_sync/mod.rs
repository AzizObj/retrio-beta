//! Fits subtitles to a video on this computer, without an account or a server.
//!
//! The times of the subtitles inside the video are the best reference. When there are none, the voices are. They are
//! heard in what the player has downloaded anyway, from the start of the video on.

mod align;
pub mod audio;
pub mod direct;
mod ear;
mod embedded;
mod engine;
mod heard;
#[cfg(test)]
mod lab;
mod last_step;
mod passed;
mod scout;
pub mod source;
mod talk;

pub use embedded::place_of;

use flume::RecvTimeoutError;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    panic::{catch_unwind, AssertUnwindSafe},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
};

/// One line of a subtitle, in seconds.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Cue {
    pub start: f64,
    pub end: f64,
    /// How many letters are said in it. 0 when that is not known.
    #[serde(default)]
    pub length: u32,
}

impl Cue {
    pub fn new(start: f64, end: f64) -> Self {
        Self {
            start,
            end,
            length: 0,
        }
    }
}

enum Order {
    Start(engine::Request, Arc<AtomicBool>),
    /// Nobody can read this request, and who sent it waits for an answer.
    Refuse(u64),
    /// The viewer left the video.
    Stop,
}

/// Hears the video away from the window and the player. A new request replaces the one before.
pub struct SubtitleSync {
    orders: flume::Sender<Order>,
    current: Mutex<Arc<AtomicBool>>,
}

impl SubtitleSync {
    pub fn new(
        send: impl Fn(&str, Value) + Send + Sync + 'static,
        mpv: Option<Arc<libmpv2::Mpv>>,
    ) -> Self {
        let (orders, receiver) = flume::unbounded::<Order>();
        thread::spawn(move || {
            let mut engine = engine::Engine::new(mpv);
            loop {
                let order = match engine.pause() {
                    Some(pause) => receiver.recv_timeout(pause),
                    None => receiver.recv().map_err(|_| RecvTimeoutError::Disconnected),
                };
                match order {
                    Ok(Order::Start(request, cancelled)) => engine.start(request, cancelled),
                    Ok(Order::Refuse(id)) => send(
                        engine::RESULT,
                        json!({ "id": id, "error": "this request cannot be read", "over": true }),
                    ),
                    Ok(Order::Stop) => engine.stop(),
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => return,
                }
                // Only the last of many orders matters.
                if receiver.is_empty() {
                    // Nothing that is broken in one video ends this for all the others.
                    let step = AssertUnwindSafe(|| engine.step(&send));
                    if catch_unwind(step).is_err() {
                        engine.give_up(&send);
                    }
                }
            }
        });
        Self {
            orders,
            current: Mutex::default(),
        }
    }

    pub fn start(&self, params: Option<&Value>) {
        let Some(params) = params else {
            return;
        };
        match engine::Request::deserialize(params) {
            Ok(request) => {
                let cancelled = Arc::new(AtomicBool::new(false));
                self.replace(cancelled.clone());
                self.orders.send(Order::Start(request, cancelled)).ok();
            }
            Err(error) => {
                eprintln!("Cannot sync the subtitles: {error}");
                if let Some(id) = params["id"].as_u64() {
                    self.orders.send(Order::Refuse(id)).ok();
                }
            }
        }
    }

    pub fn cancel(&self) {
        self.replace(Arc::default());
        self.orders.send(Order::Stop).ok();
    }

    fn replace(&self, next: Arc<AtomicBool>) {
        let before = std::mem::replace(&mut *self.current.lock().unwrap(), next);
        before.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn answers_a_request_that_nobody_can_read() {
        let (sent, answers) = flume::unbounded();
        let sync = SubtitleSync::new(
            move |name, data| {
                sent.send((name.to_owned(), data)).ok();
            },
            None,
        );
        sync.start(None);
        sync.start(Some(&json!({ "tracks": 5 })));
        sync.start(Some(&json!({ "id": 7, "tracks": 5 })));
        let (name, data) = answers.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!((name.as_str(), &data["id"]), (engine::RESULT, &json!(7)));
        assert!(data["error"].is_string());
        assert!(answers.is_empty());
    }
}
