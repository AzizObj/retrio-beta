//! Queues app messages in order and wakes the window through an NWG Notice.

use std::{
    collections::VecDeque,
    sync::{Arc, Mutex, MutexGuard},
    thread::{self, JoinHandle},
};

use flume::{Receiver, Selector, Sender};
use native_windows_gui::NoticeSender;

#[derive(Clone, Default)]
pub(super) struct Outbox(Arc<Mutex<Queue>>);

#[derive(Default)]
struct Queue {
    messages: VecDeque<String>,
    notified: bool,
}

impl Outbox {
    fn queue(&self) -> MutexGuard<'_, Queue> {
        self.0.lock().unwrap_or_else(|error| error.into_inner())
    }

    fn push(&self, text: String) -> bool {
        let mut queue = self.queue();
        queue.messages.push_back(text);
        !std::mem::replace(&mut queue.notified, true)
    }

    pub(super) fn acknowledge(&self) {
        self.queue().notified = false;
    }

    pub(super) fn pop(&self) -> Option<String> {
        self.queue().messages.pop_front()
    }

    pub(super) fn put_back(&self, text: String) {
        self.queue().messages.push_front(text);
    }
}

pub(super) struct Relay {
    stop: Option<Sender<()>>,
    thread: Option<JoinHandle<()>>,
}

impl Relay {
    pub(super) fn start(
        incoming: Receiver<String>,
        outgoing: Outbox,
        notice: NoticeSender,
    ) -> std::io::Result<Self> {
        let (stop, stopped) = flume::bounded::<()>(0);
        let thread = thread::Builder::new()
            .name("web-view-mail".into())
            .spawn(move || {
                while !stopped.is_disconnected() {
                    let text = Selector::new()
                        .recv(&stopped, |_| None)
                        .recv(&incoming, |text| text.ok())
                        .wait();
                    let Some(text) = text else { break };
                    if outgoing.push(text) {
                        notice.notice();
                    }
                }
            })?;
        Ok(Self {
            stop: Some(stop),
            thread: Some(thread),
        })
    }
}

impl Drop for Relay {
    fn drop(&mut self) {
        drop(self.stop.take());
        if let Some(thread) = self.thread.take() {
            if thread.join().is_err() {
                eprintln!("The web view mail thread stopped unexpectedly.");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Outbox;

    #[test]
    fn wakes_once_for_a_batch_and_preserves_order_when_a_post_fails() {
        let outgoing = Outbox::default();
        assert!(outgoing.push("first".into()));
        assert!(!outgoing.push("second".into()));
        outgoing.acknowledge();
        assert!(outgoing.push("third".into()));
        let first = outgoing.pop().unwrap();
        outgoing.put_back(first);
        for value in ["first", "second", "third"] {
            assert_eq!(outgoing.pop().as_deref(), Some(value));
        }
        assert!(outgoing.pop().is_none());
    }
}
