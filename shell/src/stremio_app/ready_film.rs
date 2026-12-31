//! Has a film ready before anybody presses play, so that it opens at once: the next episode, or the one to go on with.
//!
//! The engine keeps what was read of a film for a minute after its last reader. So this reads the part where the film
//! opens, and again before the minute is over, until it opens or nobody wants it any more.

use crate::stremio_app::{
    stremio_server::engine,
    subtitle_sync::{
        place_of,
        source::{Http, Reader, Source},
    },
};
use anyhow::Context;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::Read,
    sync::{
        mpsc::{channel, Receiver, RecvTimeoutError, Sender, TryRecvError},
        Arc,
    },
    thread,
    time::Duration,
};
use url::Url;

/// The player shows its first picture with less.
const PART: u64 = 8 * 1024 * 1024;
/// The engine forgets a film after a minute.
const AGAIN: Duration = Duration::from_secs(40);
/// Somebody who fell asleep doesn't need it.
const MOST_TIMES: usize = 30;

/// What the page asks for.
#[derive(Debug, Deserialize)]
struct Wish {
    url: String,
    /// Where the film opens, in seconds.
    #[serde(default)]
    time: f64,
}

/// The film that is asked for. A new one takes the place of the last one.
pub struct ReadyFilm {
    send: Arc<dyn Fn(&str, Value) + Send + Sync>,
    /// The thread that reads it ends when this is gone.
    current: Option<Sender<()>>,
}

impl ReadyFilm {
    /// `send` tells the page how big a film is when it opens, and that it has no size when it doesn't.
    pub fn new(send: impl Fn(&str, Value) + Send + Sync + 'static) -> Self {
        Self {
            send: Arc::new(send),
            current: None,
        }
    }

    /// Takes a wish from the page, or anything else when it needs no film any more.
    pub fn prepare(&mut self, params: Option<&Value>) {
        self.current = None;
        let wish = params.and_then(Wish::read);
        let send = self.send.clone();
        self.current = wish.map(|wish| {
            keep(move |ended| {
                let film = engine::film_of(&wish.url).context("no engine that could keep it");
                let opened = film.and_then(|film| Http::open_only(&film));
                let size = opened.as_ref().ok().map(|(film, _)| film.size());
                send("film-prepared", json!({ "url": wish.url, "size": size }));
                let (film, start) = opened?;
                read_part(film, start, wish.time, ended)
            })
        });
    }
}

impl Wish {
    fn read(params: &Value) -> Option<Self> {
        let wish = Self::deserialize(params).ok()?;
        let url = Url::parse(&wish.url).ok()?;
        matches!(url.scheme(), "http" | "https").then_some(wish)
    }
}

/// Reads again and again, until the other end is gone.
fn keep(read: impl Fn(&Receiver<()>) -> anyhow::Result<()> + Send + 'static) -> Sender<()> {
    let (sender, ended) = channel();
    thread::spawn(move || {
        for _ in 0..MOST_TIMES {
            if let Err(error) = read(&ended) {
                eprintln!("The film is not ready: {error:#}");
                return;
            }
            if ended.recv_timeout(AGAIN) != Err(RecvTimeoutError::Timeout) {
                return;
            }
        }
    });
    sender
}

/// Reads what the player asks for before its first picture, as long as somebody wants it.
fn read_part(
    film: impl Source + Clone + Send + Sync + 'static,
    start: Vec<u8>,
    time: f64,
    ended: &Receiver<()>,
) -> anyhow::Result<()> {
    let mut place = start.len() as u64;
    if time > 0.0 {
        // The player finds its way in a file without an index by itself.
        place = place_of(Reader::new(film.clone(), start), time).unwrap_or(place);
    }
    let size = PART.min(film.size().saturating_sub(place));
    if size == 0 {
        return Ok(());
    }
    let mut part = film.stream(place, size)?;
    let mut piece = vec![0; 64 * 1024];
    while ended.try_recv() == Err(TryRecvError::Empty) && part.read(&mut piece)? > 0 {}
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::Write, net::TcpListener};

    const SOON: Duration = Duration::from_secs(5);
    const A_MOMENT: Duration = Duration::from_millis(300);

    /// Gives every request the same answer, and tells that somebody asked.
    fn server(answer: String) -> (String, Receiver<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/film", listener.local_addr().unwrap());
        let (sender, asked) = channel();
        thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let _ = stream.read(&mut [0; 4096]);
                sender.send(()).ok();
                stream.write_all(answer.as_bytes()).ok();
            }
        });
        (address, asked)
    }

    fn part() -> String {
        "HTTP/1.1 206 Partial Content\r\nContent-Length: 4\r\nContent-Range: bytes 0-3/4\r\nConnection: close\r\n\r\nfilm".into()
    }

    /// Tells which part of it is read before it opens.
    #[derive(Clone)]
    struct Film {
        data: Arc<Vec<u8>>,
        asked: Sender<(u64, u64)>,
    }

    impl Source for Film {
        fn size(&self) -> u64 {
            self.data.len() as u64
        }
        fn fetch(&mut self, offset: u64, size: u64) -> anyhow::Result<Vec<u8>> {
            Ok(self.data[offset as usize..(offset + size) as usize].to_vec())
        }
        fn stream(&self, offset: u64, size: u64) -> anyhow::Result<Box<dyn Read + Send>> {
            self.asked.send((offset, size))?;
            Ok(Box::new(std::io::repeat(0).take(size)))
        }
    }

    fn part_of(data: Vec<u8>, time: f64) -> Option<(u64, u64)> {
        let (asked, parts) = channel();
        let start = data[..data.len().min(1000)].to_vec();
        let film = Film {
            data: Arc::new(data),
            asked,
        };
        let (_wanted, ended) = channel();
        read_part(film, start, time, &ended).unwrap();
        parts.try_recv().ok()
    }

    /// Ten pictures, one every second. The first, the fourth and the eighth need no other one.
    fn film(size: usize) -> Vec<u8> {
        let part = |name: &[u8; 4], content: &[u8]| {
            let size = (8 + content.len() as u32).to_be_bytes();
            [&size[..], name, content].concat()
        };
        let list = |name: &[u8; 4], numbers: &[u32]| {
            let numbers = numbers.iter().flat_map(|number| number.to_be_bytes());
            part(name, &numbers.collect::<Vec<_>>())
        };
        let table = [
            list(b"stts", &[0, 1, 10, 1000]),
            list(b"stss", &[0, 3, 1, 4, 8]),
            list(b"stsc", &[0, 1, 1, 5, 1]),
            list(b"stsz", &[0, 100, 10]),
            list(b"stco", &[0, 2, 10_000, 50_000]),
        ];
        let table = part(b"minf", &part(b"stbl", &table.concat()));
        let clock = list(b"mdhd", &[0, 0, 0, 1000, 0, 0]);
        let kind = list(b"hdlr", &[0, 0, u32::from_be_bytes(*b"vide")]);
        let media = part(b"mdia", &[clock, kind, table].concat());
        let index = part(b"moov", &part(b"trak", &media));
        let mut film = [part(b"ftyp", b"isom"), index].concat();
        film.resize(size, 0);
        film
    }

    #[test]
    fn reads_the_part_where_the_viewer_goes_on() {
        let size = 100_000;
        for (time, place) in [(2.5, 10_000), (3.0, 10_300), (6.9, 10_300), (7.0, 50_200)] {
            let part = part_of(film(size), time);
            assert_eq!(part, Some((place, size as u64 - place)), "{time}");
        }
        let long = part_of(film(PART as usize * 2), 7.0);
        assert_eq!(long, Some((50_200, PART)));
    }

    #[test]
    fn reads_the_beginning_of_a_film_that_starts_or_has_no_index() {
        assert_eq!(part_of(film(100_000), 0.0), Some((1000, 99_000)));
        assert_eq!(part_of(vec![7; 100_000], 60.0), Some((1000, 99_000)));
        assert_eq!(part_of(vec![7; 1000], 60.0), None);
    }

    #[test]
    fn nobody_is_asked_whom_an_add_on_names() {
        let (device, asked) = server(part());
        assert_eq!(Http::open_only(&device).unwrap().1, b"film");
        asked.recv_timeout(SOON).unwrap();
        let (film, _asked) = server(format!(
            "HTTP/1.1 307 Temporary Redirect\r\nLocation: {device}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        ));
        assert!(Http::open_only(&film).is_err());
        assert!(asked.recv_timeout(A_MOMENT).is_err());
        // The same without an engine: there is nobody who could keep the film, and the page hears it.
        let (sender, told) = channel();
        let mut ready = ReadyFilm::new(move |event, value| {
            sender.send((event.to_owned(), value)).unwrap();
        });
        ready.prepare(Some(&json!({ "url": device })));
        let (event, value) = told.recv_timeout(SOON).unwrap();
        assert_eq!(event, "film-prepared");
        assert_eq!(value, json!({ "url": device, "size": null }));
        assert!(asked.recv_timeout(A_MOMENT).is_err());
    }

    #[test]
    fn stops_when_nobody_wants_it_any_more() {
        let (sender, reads) = channel();
        let mut ready = ReadyFilm::new(|_, _| {});
        ready.current = Some(keep(move |_| Ok(sender.send(())?)));
        reads.recv_timeout(SOON).unwrap();
        ready.prepare(Some(&json!({ "url": null })));
        assert!(ready.current.is_none());
        let ended = reads.recv_timeout(SOON);
        assert_eq!(ended, Err(RecvTimeoutError::Disconnected));
    }

    #[test]
    fn opens_only_films_on_the_internet() {
        for url in [
            json!("file:///C:/film.mkv"),
            json!("magnet:?xt=urn:btih:1"),
            json!("film.mkv"),
            json!(5),
            json!(null),
        ] {
            assert!(Wish::read(&json!({ "url": url })).is_none());
        }
        assert!(Wish::read(&json!("https://a.example/film")).is_none());
        let url = "https://a.example/film";
        let wish = Wish::read(&json!({ "url": url, "time": 61.5 })).unwrap();
        assert_eq!((wish.url.as_str(), wish.time), (url, 61.5));
        assert_eq!(Wish::read(&json!({ "url": url })).unwrap().time, 0.0);
    }
}
