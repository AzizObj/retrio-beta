//! Reads the sound of a video and finds when somebody talks in it.

use super::{
    direct::{Direct, Part},
    talk::Voices,
};
use crate::stremio_app::{
    ffmpeg::{program, Running},
    held_sound::Heard,
    local_file,
    stremio_server::engine::for_reading,
};
use anyhow::{bail, Context};
use earshot::Detector;
use flume::RecvTimeoutError;
use serde::Deserialize;
use std::{
    io::{BufWriter, Read},
    path::Path,
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    thread,
    time::{Duration, Instant},
};

pub const RATE: usize = 16_000;
const FRAME: usize = 256;
pub const HOP: f64 = FRAME as f64 / RATE as f64;
const ATTEMPTS: u64 = 6;
const PROBE_TIMEOUT: Duration = Duration::from_secs(20);
const ENDS_WITHIN: Duration = Duration::from_secs(2);
/// So many seconds of a part have to come until they are heard, while the rest is still on its way.
const BITE: usize = 8;
/// The address comes from an addon. A video from the network must not reach files of this computer, and a file must
/// not reach the network.
const NETWORK: &str = "http,https,tls,tcp,crypto,hls";
const FILES: &str = "file";

fn protocols(url: &str) -> &'static str {
    match local_file::path(url) {
        Some(_) => FILES,
        None => NETWORK,
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Audio {
    pub url: String,
    /// The number of the audio track among the audio tracks.
    pub track: usize,
    protocols: &'static str,
    /// Films have the voices in the speaker in the middle, without most of the music.
    center: bool,
}

/// A part of a video that was read and has no sound in it. Another part can have some.
#[derive(Debug)]
pub struct NoSound;

impl std::fmt::Display for NoSound {
    fn fmt(&self, to: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        to.write_str("no sound came")
    }
}

impl std::error::Error for NoSound {}

/// Nothing of a part came in all of its time. The line was full, and nobody said no.
#[derive(Debug)]
pub struct TooLong;

impl std::fmt::Display for TooLong {
    fn fmt(&self, to: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        to.write_str("the sound takes too long")
    }
}

impl std::error::Error for TooLong {}

/// How a part of a video is heard beside the player.
#[derive(Clone)]
pub enum Way {
    /// From its place in the file, which is known.
    Direct(Arc<Direct>),
    /// The program opens the video by itself and looks for the place. That takes longer.
    Opened(Audio),
}

#[derive(Deserialize)]
struct Probe {
    #[serde(default)]
    streams: Vec<ProbeStream>,
}

#[derive(Deserialize)]
struct ProbeStream {
    #[serde(default)]
    channel_layout: String,
}

/// Reads everything that a program writes. A connection that breaks gets another chance.
fn run(
    command: impl Fn() -> Command,
    least: usize,
    timeout: Duration,
    cancelled: &AtomicBool,
) -> anyhow::Result<Vec<u8>> {
    let started = Instant::now();
    let mut best = Vec::new();
    for attempt in 0..ATTEMPTS {
        thread::sleep(Duration::from_millis(500 * attempt));
        let left = timeout.saturating_sub(started.elapsed());
        if left.is_zero() {
            break;
        }
        match once(command(), left, cancelled) {
            Ok(data) if data.len() >= least => return Ok(data),
            Ok(data) if data.len() > best.len() => best = data,
            Ok(_) => {}
            Err(error) if best.is_empty() => return Err(error),
            Err(_) => break,
        }
    }
    Ok(best)
}

/// Everything that the program writes, once it stops.
fn read_all(child: &mut Running) -> anyhow::Result<flume::Receiver<Vec<u8>>> {
    let mut output = child.0.stdout.take().context("no output")?;
    let (sender, receiver) = flume::bounded(1);
    thread::spawn(move || {
        let mut data = Vec::new();
        output.read_to_end(&mut data).ok();
        sender.send(data).ok();
    });
    Ok(receiver)
}

/// Whether a program that writes nothing more found no mistake. It stops at once, or it hangs.
fn ends_well(child: &mut Running) -> bool {
    let started = Instant::now();
    while started.elapsed() < ENDS_WITHIN {
        match child.0.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) => thread::sleep(Duration::from_millis(10)),
            Err(_) => return false,
        }
    }
    false
}

/// The sound that the program writes, as it comes.
fn read_on(child: &mut Running) -> anyhow::Result<flume::Receiver<Vec<i16>>> {
    let output = child.0.stdout.take().context("no output")?;
    let (sender, receiver) = flume::unbounded();
    thread::spawn(move || pass_on(output, &sender));
    Ok(receiver)
}

fn pass_on(mut output: impl Read, sender: &flume::Sender<Vec<i16>>) {
    let mut buffer = [0; RATE];
    // A sample can come in two halves.
    let mut half = 0;
    while let Ok(count @ 1..) = output.read(&mut buffer[half..]) {
        let count = half + count;
        half = count % 2;
        let whole = count - half;
        if sender.send(to_samples(&buffer[..whole])).is_err() {
            return;
        }
        buffer.copy_within(whole..count, 0);
    }
}

fn once(
    mut command: Command,
    timeout: Duration,
    cancelled: &AtomicBool,
) -> anyhow::Result<Vec<u8>> {
    output(Running(command.spawn()?), timeout, cancelled)
}

fn output(
    mut child: Running,
    timeout: Duration,
    cancelled: &AtomicBool,
) -> anyhow::Result<Vec<u8>> {
    let receiver = read_all(&mut child)?;
    let started = Instant::now();
    loop {
        if let Ok(data) = receiver.recv_timeout(Duration::from_millis(100)) {
            return Ok(data);
        }
        if cancelled.load(Ordering::Relaxed) {
            bail!("cancelled");
        }
        if started.elapsed() > timeout {
            bail!("reading the sound takes too long");
        }
    }
}

impl Audio {
    /// The sound of a video that the player has open, so nothing has to be asked first.
    pub fn known(url: &str, track: usize) -> Self {
        Self {
            url: url.to_owned(),
            track,
            protocols: protocols(url),
            center: false,
        }
    }

    pub fn open(
        tools: &Path,
        url: &str,
        track: usize,
        cancelled: &AtomicBool,
    ) -> anyhow::Result<Self> {
        let protocols = protocols(url);
        let command = || {
            let mut command = program(tools, "ffprobe.exe", protocols);
            command
                .args(["-select_streams", &format!("a:{track}")])
                .args(["-show_entries", "stream=channel_layout", "-of", "json"])
                .arg(&*for_reading(url));
            command
        };
        // Less than this is an answer without a track.
        let output = run(command, 32, PROBE_TIMEOUT, cancelled)?;
        let probe: Probe = serde_json::from_slice(&output).context("no answer from ffprobe")?;
        let stream = probe.streams.first().context("no such audio track")?;
        let center = ["3.", "4.0", "4.1", "5.", "6.", "7."]
            .iter()
            .any(|layout| stream.channel_layout.starts_with(layout));
        Ok(Self {
            center,
            ..Self::known(url, track)
        })
    }

    /// The sound of `length` seconds from `start` on, in one channel. Less at the end of the video.
    pub fn samples(
        &self,
        tools: &Path,
        start: f64,
        length: f64,
        timeout: Duration,
        cancelled: &AtomicBool,
    ) -> anyhow::Result<Vec<i16>> {
        let read = |center| self.samples_at(tools, start, length, center, timeout, cancelled);
        let samples = read(self.center)?;
        // Some files have nothing in the middle, so the whole sound is taken then.
        if self.center && is_silent(&samples) {
            return read(false);
        }
        Ok(samples)
    }

    fn command(&self, tools: &Path, start: f64, length: f64, center: bool) -> Command {
        let mut command = program(tools, "ffmpeg.exe", self.protocols);
        command
            .args(["-nostdin", "-ss", &format!("{start:.3}")])
            .args(["-t", &format!("{length:.3}"), "-i", &for_reading(&self.url)]);
        to_voices(&mut command, self.track, RATE, center);
        command
    }

    fn samples_at(
        &self,
        tools: &Path,
        start: f64,
        length: f64,
        center: bool,
        timeout: Duration,
        cancelled: &AtomicBool,
    ) -> anyhow::Result<Vec<i16>> {
        let command = || self.command(tools, start, length, center);
        // The film can end before the part does.
        let least = (length * 0.5) as usize * RATE * 2;
        Ok(to_samples(&run(command, least, timeout, cancelled)?))
    }
}

impl Way {
    /// Starts the program that writes the sound of a part, and tells when the first of it is heard, in seconds. A part
    /// from its place in the file also tells whether its connection broke.
    fn start(
        &self,
        tools: &Path,
        (start, length): (f64, f64),
        center: bool,
    ) -> anyhow::Result<(f64, Running, Option<Arc<AtomicBool>>)> {
        match self {
            Self::Direct(direct) => {
                let part = direct.part(start, length)?;
                let is_broken = part.is_broken.clone();
                let (start, child) = decode(tools, part, RATE, center)?;
                Ok((start, child, Some(is_broken)))
            }
            Self::Opened(audio) => {
                let mut command = audio.command(tools, start, length, center);
                Ok((start, Running(command.spawn()?), None))
            }
        }
    }

    /// Hears a part, from a time on and so many seconds long, while it is still on its way. `take` gets all of it that
    /// is there, again and again, until it does not want more. After `timeout` that is all. `center` is for sound with
    /// a speaker in the middle.
    pub fn follow(
        &self,
        (tools, center): (&Path, bool),
        part: (f64, f64),
        timeout: Duration,
        cancelled: &AtomicBool,
        mut take: impl FnMut(Voices) -> bool,
    ) -> anyhow::Result<()> {
        let started = Instant::now();
        for center in [center, false] {
            let (start, mut child, is_broken) = self.start(tools, part, center)?;
            let output = read_on(&mut child)?;
            let (mut samples, mut heard) = (Vec::new(), 0);
            loop {
                let next = output.recv_timeout(Duration::from_millis(100));
                let is_over =
                    next == Err(RecvTimeoutError::Disconnected) || started.elapsed() > timeout;
                samples.extend(next.unwrap_or_default());
                if cancelled.load(Ordering::Relaxed) {
                    bail!("cancelled");
                }
                let least = if is_over { RATE } else { BITE * RATE };
                if samples.len() >= heard + least && !(center && is_silent(&samples)) {
                    heard = samples.len();
                    if !take(hear(start, &samples)) {
                        return Ok(());
                    }
                }
                if is_over {
                    break;
                }
            }
            if heard > 0 {
                return Ok(());
            }
            if started.elapsed() > timeout {
                return Err(TooLong.into());
            }
            let is_whole = match is_broken {
                Some(is_broken) => !is_broken.load(Ordering::Relaxed),
                None => ends_well(&mut child),
            };
            if !is_whole {
                bail!("the video cannot be read there");
            }
            // Some files have nothing in the middle, so the whole sound is taken then.
            if !center || samples.is_empty() {
                return Err(NoSound.into());
            }
        }
        Ok(())
    }
}

/// Starts the program with a part that is on its way.
fn decode(tools: &Path, part: Part, rate: usize, center: bool) -> anyhow::Result<(f64, Running)> {
    let start = part.start;
    let mut command = program(tools, "ffmpeg.exe", "pipe");
    command.args(["-f", "matroska", "-i", "pipe:0"]);
    to_voices(&mut command, 0, rate, center);
    let mut child = Running(command.stdin(Stdio::piped()).spawn()?);
    let input = child.0.stdin.take().context("no input")?;
    // This ends with the part, or with the program.
    thread::spawn(move || part.write(BufWriter::new(input)).ok());
    Ok((start, child))
}

/// The same decoder as the scout's, with the clock of the first frame in the file.
pub fn held(
    tools: &Path,
    part: Part,
    rate: usize,
    center: bool,
    cancelled: &AtomicBool,
) -> anyhow::Result<Heard> {
    let (start, child) = decode(tools, part, rate, center)?;
    let samples = to_samples(&output(child, Duration::from_secs(30), cancelled)?);
    if samples.len() < rate {
        bail!("no sound in this part");
    }
    Ok(Heard { start, samples })
}

/// A hole in the sound becomes silence, so everything after it keeps its time.
fn to_voices(command: &mut Command, track: usize, rate: usize, center: bool) {
    let channel = if center {
        "pan=mono|c0=FC"
    } else {
        "aformat=channel_layouts=mono"
    };
    command
        .args(["-map", &format!("0:a:{track}")])
        .args(["-vn", "-sn", "-dn", "-af"])
        .arg(format!("{channel},aresample={rate}:async=1:first_pts=0"))
        .args(["-f", "s16le", "pipe:1"]);
}

pub fn is_silent(samples: &[i16]) -> bool {
    samples.iter().all(|sample| sample.unsigned_abs() < 64)
}

fn to_samples(bytes: &[u8]) -> Vec<i16> {
    bytes
        .as_chunks()
        .0
        .iter()
        .map(|bytes| i16::from_le_bytes(*bytes))
        .collect()
}

/// How likely it is that somebody talks, for every moment of the sound.
pub fn hear(start: f64, samples: &[i16]) -> Voices {
    let mut detector = Detector::default();
    let scores = samples
        .as_chunks::<FRAME>()
        .0
        .iter()
        .map(|frame| detector.predict(&frame[..]).as_f32())
        .collect();
    Voices { start, scores }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    /// Gives so many bytes at once.
    struct Pieces<'a>(&'a [u8], usize);

    impl Read for Pieces<'_> {
        fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
            let most = self.1.min(buffer.len());
            (&mut self.0).take(most as u64).read(buffer)
        }
    }

    #[test]
    fn a_server_that_refuses_is_no_part_without_sound() {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = server.local_addr().unwrap();
        thread::spawn(move || {
            for guest in server.incoming().flatten() {
                let mut guest = guest;
                guest.read(&mut [0; 4096]).ok();
                let answer =
                    "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                guest.write_all(answer.as_bytes()).ok();
            }
        });
        let way = Way::Opened(Audio::known(&format!("http://{address}/film.mkv"), 0));
        let tools = Path::new(env!("CARGO_MANIFEST_DIR")).join("bin");
        let error = way
            .follow(
                (&tools, false),
                (10.0, 20.0),
                Duration::from_secs(20),
                &AtomicBool::new(false),
                |_| true,
            )
            .unwrap_err();
        assert!(error.downcast_ref::<NoSound>().is_none(), "{:#}", error);
    }

    #[test]
    fn passes_on_every_sample_however_it_comes() {
        let sound: Vec<i16> = (i16::MIN..=i16::MAX).collect();
        let bytes: Vec<u8> = sound.iter().flat_map(|s| s.to_le_bytes()).collect();
        // More than fits, when the computer is busy, and halves of samples.
        for most in [usize::MAX, 4097, 1] {
            let (sender, receiver) = flume::unbounded();
            pass_on(Pieces(&bytes, most), &sender);
            drop(sender);
            assert!(receiver.iter().flatten().eq(sound.iter().copied()));
        }
    }
}
