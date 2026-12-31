//! Holds the newest waiting launch command and reads media outside the UI thread.

use std::thread;

use serde_json::json;

use super::MainWindow;
use crate::stremio_app::{
    limits::HANDOFF_INTERVAL,
    open_media::{self, Media},
    page,
    requests::{self, Queue, WindowRequest},
    single_instance::Listener,
};

#[derive(Default)]
pub(super) struct Pending {
    address: Option<String>,
    reading: bool,
    number: u64,
}

impl Pending {
    pub(super) fn replace(&mut self, address: String) {
        self.invalidate();
        self.address = Some(address);
    }

    pub(super) fn invalidate(&mut self) {
        self.number += 1;
        self.reading = false;
    }

    fn start(&mut self, ready: bool) -> Option<(u64, String)> {
        if !ready || self.reading {
            return None;
        }
        let address = self.address.clone()?;
        self.reading = true;
        Some((self.number, address))
    }

    fn finish(&mut self, number: u64) -> bool {
        if self.reading && number == self.number {
            self.reading = false;
            self.address = None;
            true
        } else {
            false
        }
    }
}

pub(super) fn listen(mut listener: Listener, queue: Queue) {
    if let Err(error) = requests::spawn("other app copies", move || loop {
        match listener.next() {
            Ok(bytes) => {
                if !queue.push(WindowRequest::Open(command(bytes))) {
                    break;
                }
            }
            Err(error) => {
                if queue.send.is_disconnected() {
                    break;
                }
                eprintln!("Could not read a command from another copy: {error}");
                thread::sleep(HANDOFF_INTERVAL);
            }
        }
    }) {
        eprintln!("Could not listen for commands from other copies: {error}");
    }
}

fn command(bytes: Vec<u8>) -> Option<String> {
    if bytes.is_empty() {
        return None;
    }
    match String::from_utf8(bytes) {
        Ok(address) => Some(address),
        Err(_) => {
            eprintln!("Another copy sent a command that was not UTF-8.");
            None
        }
    }
}

impl MainWindow {
    pub(super) fn open_command(&self, command: Option<String>) {
        self.show();
        if let Some(command) = command {
            self.command.borrow_mut().replace(command);
            self.read_command();
        }
    }

    pub(super) fn read_command(&self) {
        let Some(queue) = self.queue.get().cloned() else {
            return;
        };
        let ready = self.page_start.watch.borrow().is_ready();
        let pending = self.command.borrow_mut().start(ready);
        if let Some((number, address)) = pending {
            if let Err(error) = requests::spawn("open media", move || {
                let reply = media_reply(open_media::read(&address));
                queue.push(WindowRequest::MediaRead(number, reply));
            }) {
                eprintln!("Could not start the media reader: {error}");
                self.media_read(number, media_reply(Err("Could not read the media.")));
            }
        }
    }

    pub(super) fn media_read(&self, number: u64, reply: String) {
        if self.page_start.watch.borrow().is_ready() && self.command.borrow_mut().finish(number) {
            self.send(reply);
        }
    }
}

fn media_reply(result: Result<Media, &str>) -> String {
    match result {
        Ok(Media::Address(address)) => page::message("open-media", address),
        Ok(Media::Torrent { name, data }) => {
            page::message("open-torrent", json!({"name": name, "data": data}))
        }
        Err(error) => page::message("open-error", error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_newest_command_and_ignores_old_reads() {
        let mut pending = Pending::default();
        pending.replace("first".into());
        assert!(pending.start(false).is_none());
        pending.replace("second".into());
        let (second, address) = pending.start(true).unwrap();
        assert_eq!(address, "second");
        assert!(pending.start(true).is_none());
        pending.replace("third".into());
        let (third, _) = pending.start(true).unwrap();
        assert!(!pending.finish(second));
        assert!(pending.finish(third));
        assert!(pending.start(true).is_none());
    }

    #[test]
    fn reopening_keeps_unfinished_media_until_the_page_is_ready_again() {
        let mut pending = Pending::default();
        pending.replace("media".into());
        let (old, _) = pending.start(true).unwrap();
        pending.invalidate();
        assert!(!pending.finish(old));
        assert!(pending.start(false).is_none());
        let (new, address) = pending.start(true).unwrap();
        assert_ne!(old, new);
        assert_eq!(address, "media");
        assert!(pending.finish(new));
    }

    #[test]
    fn creates_the_three_media_replies() {
        assert_eq!(
            media_reply(Ok(Media::Address("magnet:media".into()))),
            page::message("open-media", "magnet:media")
        );
        assert_eq!(
            media_reply(Ok(Media::Torrent {
                name: "film".into(),
                data: "YWJj".into()
            })),
            page::message("open-torrent", json!({"name": "film", "data": "YWJj"}))
        );
        assert_eq!(
            media_reply(Err("unreadable")),
            page::message("open-error", "unreadable")
        );
        assert_eq!(command(Vec::new()), None);
        assert_eq!(
            command(b"stremio://media".to_vec()).as_deref(),
            Some("stremio://media")
        );
    }
}
