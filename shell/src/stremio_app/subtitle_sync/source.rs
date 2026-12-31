//! Reads parts of a video without reading all of it.

use crate::stremio_app::stremio_server::engine::{
    for_held, for_reading, is_own, with_key, without_keys,
};
use anyhow::{bail, Context};
use reqwest::{
    blocking::{Client, ClientBuilder, Response},
    redirect::Policy,
    StatusCode,
};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::OnceLock,
    time::{Duration, Instant},
};

/// Small reads next to each other share one request.
const CHUNK: u64 = 256 * 1024;
const TIMEOUT: Duration = Duration::from_secs(20);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
/// Who has to wait longer than this for a part does without it.
const LONGEST_WAIT: Duration = Duration::from_secs(5);
/// What the engine holds comes from the memory of this computer.
const HELD_TIMEOUT: Duration = Duration::from_secs(10);

pub trait Source {
    fn size(&self) -> u64;
    fn fetch(&mut self, offset: u64, size: u64) -> anyhow::Result<Vec<u8>>;
    /// A part as it comes, from the place that has all of it. Several can be on their way at the same time.
    fn stream(&self, offset: u64, size: u64) -> anyhow::Result<Box<dyn Read + Send>>;
}

#[derive(Clone)]
pub struct Http {
    client: Client,
    url: String,
    /// Where the address leads to, so the next requests do not have to follow the same way again.
    place: String,
    /// Where the engine gives what it holds of the file. It costs the server of the film nothing, and a busy one has no
    /// say in it.
    held: Option<String>,
    size: u64,
}

impl Http {
    /// Also gives the start of the file, because it can come with the first answer.
    pub fn open(url: &str) -> anyhow::Result<(Self, Vec<u8>)> {
        let first = for_reading(url);
        // Our engine is on this computer, and no proxy stands between.
        let client = if is_own(&first) {
            Client::builder().no_proxy()
        } else {
            Client::builder()
        };
        let held = for_held(url);
        if let Some((size, start)) = held.as_deref().and_then(start_of_held) {
            let place = without_keys(&first).into_owned();
            let url = place.clone();
            let client = client.connect_timeout(CONNECT_TIMEOUT).timeout(TIMEOUT);
            let client = client.build()?;
            let file = Self {
                client,
                url,
                place,
                held,
                size,
            };
            return Ok((file, start));
        }
        let (file, start) = Self::open_with(client, &first, url)?;
        Ok((Self { held, ..file }, start))
    }

    /// The same, but whoever has this address must not send us to another one.
    pub fn open_only(address: &str) -> anyhow::Result<(Self, Vec<u8>)> {
        let client = Client::builder().no_proxy().redirect(Policy::none());
        Self::open_with(client, address, &without_keys(address))
    }

    fn open_with(client: ClientBuilder, first: &str, url: &str) -> anyhow::Result<(Self, Vec<u8>)> {
        let client = client
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(TIMEOUT)
            .build()?;
        let response = ask(&client, first, 0, CHUNK, &mut false)?;
        let size = size_of(&response).context("the server does not tell the size of the file")?;
        let place = without_keys(response.url().as_str()).into_owned();
        let start = read(response, CHUNK.min(size))?;
        // What the engine reads is asked from the engine alone, also when it says no: it keeps everybody who reads a
        // film in line for the server of the film.
        let url = if is_own(&place) {
            place.clone()
        } else {
            url.to_owned()
        };
        Ok((
            Self {
                client,
                url,
                place,
                held: None,
                size,
            },
            start,
        ))
    }

    /// A part that the engine holds, or nothing when it holds it no more. Only the engine may answer, and a part that
    /// is missing gets no second request.
    pub fn held(
        address: &str,
        offset: u64,
        size: u64,
    ) -> anyhow::Result<Option<std::io::Take<Response>>> {
        let Some(response) = Self::ask_held(address, offset, size)? else {
            return Ok(None);
        };
        // The film can end before the part does.
        let size = response.content_length().map_or(size, |all| all.min(size));
        Ok(Some(response.take(size)))
    }

    fn ask_held(address: &str, offset: u64, size: u64) -> anyhow::Result<Option<Response>> {
        // Making one starts a thread, and this is asked for every few seconds of a film.
        static CLIENT: OnceLock<Option<Client>> = OnceLock::new();
        let client = CLIENT.get_or_init(|| {
            let client = Client::builder().no_proxy().redirect(Policy::none());
            client.timeout(HELD_TIMEOUT).build().ok()
        });
        let client = client.as_ref().context("cannot ask the engine")?;
        let last = offset.saturating_add(size).saturating_sub(1);
        let response = client
            .get(address)
            .header("Range", format!("bytes={offset}-{last}"))
            .send()
            .map_err(reqwest::Error::without_url)?;
        match response.status() {
            StatusCode::PARTIAL_CONTENT => Ok(Some(response)),
            StatusCode::CONFLICT => Ok(None),
            status => bail!("the engine answered {status}"),
        }
    }
}

/// How big the whole file is, as an answer with a part of it tells.
fn size_of(response: &Response) -> Option<u64> {
    let range = response.headers().get("content-range")?.to_str().ok()?;
    range.rsplit('/').next()?.parse().ok()
}

/// The size of the file and its start, when the engine holds that.
fn start_of_held(address: &str) -> Option<(u64, Vec<u8>)> {
    let response = Http::ask_held(address, 0, CHUNK).ok()??;
    let size = size_of(&response)?;
    let start = read(response, CHUNK.min(size)).ok()?;
    (start.len() as u64 == CHUNK.min(size)).then_some((size, start))
}

/// Asks for a part. The film comes first, so who is told to come back later does that once, and `has_waited` tells it.
fn ask(
    client: &Client,
    url: &str,
    offset: u64,
    size: u64,
    has_waited: &mut bool,
) -> anyhow::Result<Response> {
    let last = offset.saturating_add(size).saturating_sub(1);
    let send = || {
        let request = client.get(url);
        let request = request.header("Range", format!("bytes={offset}-{last}"));
        request.send().map_err(reqwest::Error::without_url)
    };
    let mut response = send()?;
    if let Some(wait) = asks_to_wait(&response).filter(|_| !*has_waited) {
        *has_waited = true;
        drop(response);
        std::thread::sleep(wait);
        response = send()?;
    }
    if response.status() != StatusCode::PARTIAL_CONTENT {
        bail!("the server answered {}", response.status());
    }
    Ok(response)
}

/// How long the server wants to be left alone, when that is short.
fn asks_to_wait(response: &Response) -> Option<Duration> {
    let is_busy = [
        StatusCode::SERVICE_UNAVAILABLE,
        StatusCode::TOO_MANY_REQUESTS,
    ]
    .contains(&response.status());
    let seconds = response.headers().get("retry-after")?.to_str().ok()?;
    let wait = Duration::from_secs(seconds.trim().parse().ok()?);
    (is_busy && wait <= LONGEST_WAIT).then_some(wait)
}

/// Reads an answer to its end. A server that ignores the end of the range must not send the whole film.
fn read(response: impl Read, size: u64) -> anyhow::Result<Vec<u8>> {
    let started = Instant::now();
    let mut data = Vec::with_capacity(size.min(CHUNK) as usize);
    response.take(size).read_to_end(&mut data)?;
    if started.elapsed() > TIMEOUT {
        bail!("the server is too slow");
    }
    Ok(data)
}

impl Source for Http {
    fn size(&self) -> u64 {
        self.size
    }
    fn fetch(&mut self, offset: u64, size: u64) -> anyhow::Result<Vec<u8>> {
        let held = self.held_part(offset, size);
        if let Some(data) = held.and_then(|part| read(part, size).ok()) {
            if data.len() as u64 == size {
                return Ok(data);
            }
        }
        read(self.asked_part(offset, size)?, size)
    }
    fn stream(&self, offset: u64, size: u64) -> anyhow::Result<Box<dyn Read + Send>> {
        Ok(Box::new(self.asked_part(offset, size)?))
    }
}

impl Http {
    fn held_part(&self, offset: u64, size: u64) -> Option<std::io::Take<Response>> {
        Self::held(self.held.as_deref()?, offset, size).ok()?
    }

    /// A part from the server of the film.
    fn asked_part(&self, offset: u64, size: u64) -> anyhow::Result<std::io::Take<Response>> {
        let mut has_waited = false;
        let mut request = |url: &str| {
            let response = ask(&self.client, &with_key(url), offset, size, &mut has_waited);
            response.map_err(|error| (error, has_waited))
        };
        let response = match request(&self.place) {
            // Some places are good for one answer only. A server that stays busy is left alone.
            Err((_, false)) if self.place != self.url => request(&self.url),
            response => response,
        };
        let response = response.map_err(|(error, _)| error)?;
        Ok(response.take(size))
    }
}

/// A video that is on this computer.
pub struct Local {
    path: PathBuf,
    size: u64,
}

impl Local {
    pub fn open(path: &Path) -> anyhow::Result<Self> {
        let size = File::open(path)?.metadata()?.len();
        let path = path.to_owned();
        Ok(Self { path, size })
    }
}

impl Source for Local {
    fn size(&self) -> u64 {
        self.size
    }
    fn fetch(&mut self, offset: u64, size: u64) -> anyhow::Result<Vec<u8>> {
        read(self.stream(offset, size)?, size)
    }
    fn stream(&self, offset: u64, size: u64) -> anyhow::Result<Box<dyn Read + Send>> {
        let mut file = File::open(&self.path)?;
        file.seek(SeekFrom::Start(offset))?;
        Ok(Box::new(file.take(size)))
    }
}

/// Keeps the last part that was read.
pub struct Reader<S> {
    source: S,
    start: u64,
    data: Vec<u8>,
}

impl<S: Source> Reader<S> {
    /// `start` is the start of the file, as much of it as is there already.
    pub fn new(source: S, start: Vec<u8>) -> Self {
        Self {
            source,
            start: 0,
            data: start,
        }
    }
    pub fn into_source(self) -> S {
        self.source
    }
    pub fn size(&self) -> u64 {
        self.source.size()
    }
    /// Returns fewer bytes only at the end of the file.
    pub fn read(&mut self, offset: u64, size: u64) -> anyhow::Result<&[u8]> {
        let end = (offset.saturating_add(size)).min(self.size());
        if offset >= end {
            return Ok(&[]);
        }
        let held = self.start + self.data.len() as u64;
        if !(self.start..held).contains(&offset) {
            self.data.clear();
            self.start = offset;
        }
        let held = self.start + self.data.len() as u64;
        if end > held {
            // What is there already is not asked for again.
            let wanted = (end - held).max(CHUNK).min(self.size() - held);
            self.data.extend(self.source.fetch(held, wanted)?);
            if self.start + (self.data.len() as u64) < end {
                bail!("the file ended too early");
            }
        }
        let from = (offset - self.start) as usize;
        Ok(&self.data[from..from + (end - offset) as usize])
    }
}

#[cfg(test)]
pub struct Bytes(pub Vec<u8>);

#[cfg(test)]
impl Source for Bytes {
    fn size(&self) -> u64 {
        self.0.len() as u64
    }
    fn fetch(&mut self, offset: u64, size: u64) -> anyhow::Result<Vec<u8>> {
        Ok(self.0[offset as usize..(offset + size) as usize].to_vec())
    }
    fn stream(&self, offset: u64, size: u64) -> anyhow::Result<Box<dyn Read + Send>> {
        let data = self.0[offset as usize..(offset + size) as usize].to_vec();
        Ok(Box::new(std::io::Cursor::new(data)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_parts_of_a_file_of_this_computer() {
        let path = std::env::temp_dir().join(format!("source-{}", uuid::Uuid::new_v4()));
        let bytes: Vec<u8> = (0..=255).cycle().take(CHUNK as usize + 10).collect();
        std::fs::write(&path, &bytes).unwrap();
        let mut reader = Reader::new(Local::open(&path).unwrap(), Vec::new());
        assert_eq!(reader.size(), bytes.len() as u64);
        assert_eq!(reader.read(3, 4).unwrap(), &bytes[3..7]);
        assert_eq!(reader.read(CHUNK, 100).unwrap(), &bytes[CHUNK as usize..]);
        assert!(reader.read(CHUNK * 2, 1).unwrap().is_empty());
        drop(reader);
        std::fs::remove_file(path).unwrap();
    }

    /// A server that gives these answers, one after the other.
    fn server(answers: &'static [&'static str]) -> (String, std::thread::JoinHandle<usize>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/film", listener.local_addr().unwrap());
        let served = std::thread::spawn(move || {
            for answer in answers {
                let (mut stream, _) = listener.accept().unwrap();
                let mut asked = Vec::new();
                while !asked.ends_with(b"\r\n\r\n") {
                    let mut byte = [0];
                    if stream.read(&mut byte).unwrap() == 0 {
                        break;
                    }
                    asked.push(byte[0]);
                }
                std::io::Write::write_all(&mut stream, answer.as_bytes()).unwrap();
            }
            listener.set_nonblocking(true).unwrap();
            answers.len() + usize::from(listener.accept().is_ok())
        });
        (address, served)
    }

    const PART: &str =
        "HTTP/1.1 206 Partial Content\r\nContent-Length: 4\r\nContent-Range: bytes 0-3/4\r\nConnection: close\r\n\r\nfilm";

    #[test]
    fn comes_back_once_when_the_server_is_busy() {
        const BUSY: &str =
            "HTTP/1.1 503 Busy\r\nRetry-After: 1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        let client = Client::builder().no_proxy().build().unwrap();
        let (address, served) = server(&[BUSY, PART]);
        let started = Instant::now();
        let response = ask(&client, &address, 0, 4, &mut false).unwrap();
        assert_eq!(read(response, 4).unwrap(), b"film");
        assert!(started.elapsed() >= Duration::from_secs(1));
        assert_eq!(served.join().unwrap(), 2);
        // Once is enough, because the film needs this server too.
        let (address, served) = server(&[BUSY, BUSY]);
        assert!(ask(&client, &address, 0, 4, &mut false).is_err());
        assert_eq!(served.join().unwrap(), 2);
        // Also when the film is at another place than its address says.
        let (place, served) = server(&[BUSY, BUSY]);
        let film = |place: String| Http {
            client: client.clone(),
            url: "http://127.0.0.1:9/film".to_owned(),
            place,
            held: None,
            size: 4,
        };
        let started = Instant::now();
        assert!(film(place).stream(0, 4).is_err());
        assert_eq!(served.join().unwrap(), 2);
        assert!(started.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn asks_the_address_again_when_a_place_is_used_up() {
        const GONE: &str =
            "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        let ((place, used), (url, served)) = (server(&[GONE]), server(&[PART]));
        let film = Http {
            client: Client::builder().no_proxy().build().unwrap(),
            url,
            place,
            held: None,
            size: 4,
        };
        assert_eq!(read(film.stream(0, 4).unwrap(), 4).unwrap(), b"film");
        assert_eq!((used.join().unwrap(), served.join().unwrap()), (1, 1));
    }

    #[test]
    fn takes_what_the_engine_holds_before_it_asks_the_server() {
        const GONE: &str =
            "HTTP/1.1 409 Conflict\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        let (held, asked) = server(&[PART, PART, GONE]);
        let (place, served) = server(&[PART]);
        assert_eq!(start_of_held(&held), Some((4, b"film".to_vec())));
        let mut film = Http {
            client: Client::builder().no_proxy().build().unwrap(),
            url: place.clone(),
            place,
            held: Some(held),
            size: 4,
        };
        // The first part is there, and the second one is there no more.
        assert_eq!(film.fetch(0, 4).unwrap(), b"film");
        assert_eq!(film.fetch(0, 4).unwrap(), b"film");
        assert_eq!((asked.join().unwrap(), served.join().unwrap()), (3, 1));
    }

    #[test]
    fn does_without_a_part_that_would_take_too_long() {
        let client = Client::builder().no_proxy().build().unwrap();
        for answer in [
            &["HTTP/1.1 503 Busy\r\nRetry-After: 60\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"] as &[&str],
            &["HTTP/1.1 429 Too Many Requests\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"],
            &["HTTP/1.1 404 Not Found\r\nRetry-After: 1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"],
        ] {
            let (address, served) = server(answer);
            let started = Instant::now();
            assert!(ask(&client, &address, 0, 4, &mut false).is_err());
            assert!(started.elapsed() < Duration::from_secs(1));
            assert_eq!(served.join().unwrap(), 1);
        }
    }
}
