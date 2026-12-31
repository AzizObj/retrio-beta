//! Reads the sound of a part of a video from the place where it is, without its pictures.
//!
//! A program that opens the video once more reads its start, its index and some pictures before the first sound comes,
//! and that takes many seconds from a far server. The index is known here already, so the first answer of the server is
//! the sound. The program that decodes it gets a small film file with nothing else in it.

use super::{
    audio::NoSound,
    embedded,
    passed::{Basket, Captions, Passed, Watcher},
    source::{Http, Local, Reader, Source},
};
use crate::stremio_app::{
    held_sound::Held,
    local_file,
    stremio_server::{engine::for_held, is_server_address, is_torrent},
};
use anyhow::{anyhow, bail, Context};
use std::{
    convert::TryFrom,
    io::{self, BufReader, Read, Write},
    iter,
    ops::Range,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

pub const CLUSTER: u32 = 0x1F43_B675;
pub const CLUSTER_TIMESTAMP: u32 = 0xE7;
pub const SEGMENT: u32 = 0x1853_8067;
pub const INFO: u32 = 0x1549_A966;
pub const TIMESTAMP_SCALE: u32 = 0x2AD7B1;
pub const TRACKS: u32 = 0x1654_AE6B;
pub const TRACK_ENTRY: u32 = 0xAE;
pub const TRACK_NUMBER: u32 = 0xD7;
pub const TRACK_TYPE: u32 = 0x83;
pub const CODEC_ID: u32 = 0x86;
pub const SOUND_TRACK: u64 = 2;
const TRACK_ID: u32 = 0x73C5;
const CODEC_PRIVATE: u32 = 0x63A2;
const AUDIO: u32 = 0xE1;
const SAMPLING_FREQUENCY: u32 = 0xB5;
const CHANNELS: u32 = 0x9F;
const BLOCK_GROUP: u32 = 0xA0;
const BLOCK: u32 = 0xA1;
const SIMPLE_BLOCK: u32 = 0xA3;
const BLOCK_DURATION: u32 = 0x9B;
const FILE_HEAD: u32 = 0x1A45_DFA3;
const FILE_KIND: u32 = 0x4282;

/// The sound can be written a little before or after the pictures of its time, in seconds.
const NEAR: f64 = 1.0;
/// The first sound that the player holds can be this much before the cluster that it began with.
const EARLY: f64 = 0.25;
/// So many bytes are asked from the engine at once. The player holds no more of a film either, and only the sound of them
/// is kept here.
pub const HELD_AT_ONCE: u64 = 160 << 20;
/// No piece of sound is bigger, no film has more of them, and no part of it either. A broken file can claim anything.
const MOST_FRAME: u64 = 1 << 20;
const MOST_PIECES: usize = 1 << 23;
const MOST_IN_PART: usize = 1 << 16;
/// The number of a track is written in two bytes here.
const MOST_TRACK: u64 = 0x3FFE;

/// Where the sound of a video is in its file.
#[derive(Debug)]
pub enum Map {
    /// Matroska writes it between the pictures, and its index knows some places.
    Clusters(Clusters),
    /// MP4 knows the place of every piece.
    Samples(Samples),
}

#[derive(Debug)]
pub struct Clusters {
    /// The clock of the file, in parts of a second as the file writes it, and what it shows when the film starts.
    pub scale: u64,
    pub zero: u64,
    /// What the file says about this track, and its number.
    pub entry: Vec<u8>,
    pub number: u64,
    /// Times and places, one after the other.
    pub points: Vec<(f64, u64)>,
    pub end: u64,
    /// The subtitles that the index says nothing about, and their lines that passed while somebody read the sound.
    pub captions: Vec<Captions>,
    pub basket: Basket,
}

#[derive(Debug)]
pub struct Samples {
    /// What a Matroska file would say about this track.
    pub entry: Vec<u8>,
    pub ticks_per_second: f64,
    /// How much later than its own clock the track is heard, in seconds.
    pub delay: f64,
    /// How many pieces have the same length, and that length.
    pub lengths: Vec<(u32, u32)>,
    pub sizes: Sizes,
    /// From which chunk on there are so many pieces in every one.
    pub runs: Vec<(u32, u32)>,
    pub chunks: Vec<u64>,
}

/// How many bytes every piece has.
#[derive(Debug)]
pub enum Sizes {
    Same(u32),
    Each(Vec<u32>),
}

/// A piece of sound as it is in the file, with its time on the clock of the small file.
struct Frame {
    ticks: u64,
    flags: u8,
    data: Vec<u8>,
}

/// One piece of an MP4: when it is heard, and where it is.
struct Piece {
    time: f64,
    offset: u64,
    size: u32,
}

/// Who has what the player downloaded of a video, so that the server of the video is not asked for it again.
pub enum Keeper {
    /// Our engine holds what it gave to the player of a film behind a link, for a while. This is where it gives that,
    /// and nothing else.
    Engine(String),
    /// The file itself is at hand: on this computer, or as a torrent whose pieces the server of the app has.
    File,
}

impl Keeper {
    pub fn of(url: &str) -> Option<Self> {
        if local_file::path(url).is_some() || (is_server_address(url) && is_torrent(url)) {
            return Some(Self::File);
        }
        for_held(url).map(Self::Engine)
    }
}

/// What came of a part that the player holds.
pub enum HeldSound {
    Sound(Part),
    /// Only its first part came, because the engine holds no more of it now.
    Cut(Part),
    /// All of the part came, and there is no sound in it.
    Silent,
    /// The engine holds it no more.
    Gone,
}

/// The sound of one part, on its way.
pub struct Part {
    /// When its first sound is heard, in seconds.
    pub start: f64,
    head: Vec<u8>,
    track: u64,
    first: Frame,
    rest: Box<dyn Iterator<Item = Frame> + Send>,
    /// The connection broke before the end of it.
    pub is_broken: Arc<AtomicBool>,
}

/// A video whose sound can be read at any place.
pub struct Direct {
    pub source: Box<dyn Source + Send + Sync>,
    pub map: Map,
}

impl Direct {
    /// How many bytes have to be read for a part.
    pub fn bytes(&self, start: f64, length: f64) -> u64 {
        let (from, to) = match &self.map {
            Map::Clusters(clusters) => clusters.range(start, length),
            Map::Samples(samples) => range(&samples.part(start, length)),
        };
        to.saturating_sub(from)
    }

    /// The index of a video, when the sound of every part of it can be read by itself. The intro needs it even when
    /// nobody asked for subtitles. Our engine has most of it from the player already.
    pub fn open(url: &str, track: usize) -> anyhow::Result<Option<Self>> {
        let contents = match local_file::path(url) {
            Some(path) => embedded::read(Reader::new(Local::open(&path)?, Vec::new()), track),
            None => {
                let (file, start) = Http::open(url)?;
                embedded::read(Reader::new(file, start), track)
            }
        };
        let mut sound = contents?.sound;
        if let Some(Map::Clusters(clusters)) = sound.as_mut().map(|sound| &mut sound.map) {
            clusters.captions.clear();
        }
        Ok(sound)
    }

    /// The lines of the subtitles inside the file that passed since the last time.
    pub fn passed(&self) -> Vec<Passed> {
        match &self.map {
            Map::Clusters(clusters) => clusters.basket.take(),
            Map::Samples(_) => Vec::new(),
        }
    }

    /// What the player holds, up to the last sound that surely came.
    pub fn arrived(&self, held: Held) -> Option<Held> {
        let start = match &self.map {
            Map::Clusters(clusters) => {
                let points = &clusters.points;
                // After a jump the player began with a cluster, and holds none before it. The reader begins one
                // cluster early, so it starts where that one is the cluster of the player.
                let before = points.partition_point(|point| point.0 < held.start - EARLY);
                // In the first cluster the player began with the film itself.
                let is_first = points.partition_point(|point| point.0 <= held.start + EARLY) <= 1;
                match before {
                    0 => held.start,
                    _ if is_first => held.start,
                    _ => held.start.max(points.get(before)?.0 + NEAR + 0.001),
                }
            }
            Map::Samples(_) => held.start,
        };
        // Whoever reads the sound stops at its time, so nothing after that has to be there.
        let end = held.end - NEAR;
        (start < end).then_some(Held { start, end })
    }

    /// As much of the start of a part as the keeper gives at once: the engine gives all of it or nothing, so no more
    /// than so many bytes. Nothing, when not even a second of it is.
    /// Where a part must end so that it reads nothing of what a part from `time` reads.
    pub fn before(&self, time: f64) -> f64 {
        match &self.map {
            Map::Clusters(clusters) => {
                let points = &clusters.points;
                let count = points.partition_point(|point| point.0 <= time - NEAR);
                let first = points.get(count.saturating_sub(1));
                first.map_or(time, |point| point.0) - NEAR - 0.001
            }
            Map::Samples(_) => time - NEAR,
        }
    }

    pub fn within(&self, keeper: &Keeper, wanted: Range<f64>, most: u64) -> Option<Range<f64>> {
        if matches!(keeper, Keeper::File) {
            return Some(wanted);
        }
        let length = wanted.end - wanted.start;
        let end = match &self.map {
            Map::Clusters(clusters) => {
                let (from, to) = clusters.range(wanted.start, length);
                if to.saturating_sub(from) <= most {
                    return Some(wanted);
                }
                let last = from.saturating_add(most);
                let count = clusters.points.partition_point(|point| point.1 <= last);
                clusters.points[..count].last()?.0 - NEAR - 0.001
            }
            Map::Samples(samples) => {
                let pieces = samples.part(wanted.start, length);
                let (from, to) = range(&pieces);
                if to.saturating_sub(from) <= most {
                    return Some(wanted);
                }
                let last = from.saturating_add(most);
                let fit = pieces.iter().take_while(|piece| piece.end() <= last);
                fit.last()?.time
            }
        };
        let end = end.min(wanted.end);
        (end - wanted.start >= 1.0).then_some(wanted.start..end)
    }

    /// The sound of a part that the player holds, from who keeps it.
    pub fn kept(&self, keeper: &Keeper, wanted: &Range<f64>) -> anyhow::Result<HeldSound> {
        match keeper {
            Keeper::Engine(address) => self.held(address, wanted),
            Keeper::File => {
                let part = self.read(wanted.start, wanted.end - wanted.start, &Arc::default())?;
                Ok(part.map_or(HeldSound::Silent, HeldSound::Sound))
            }
        }
    }

    /// The sound of a part that the engine holds, as far as it holds it.
    fn held(&self, address: &str, wanted: &Range<f64>) -> anyhow::Result<HeldSound> {
        let length = wanted.end - wanted.start;
        let pieces = match &self.map {
            Map::Clusters(_) => Vec::new(),
            Map::Samples(samples) => samples.part(wanted.start, length),
        };
        let (from, to) = match &self.map {
            Map::Clusters(clusters) => clusters.range(wanted.start, length),
            Map::Samples(_) => range(&pieces),
        };
        let Some(size) = to.checked_sub(from).filter(|size| *size > 0) else {
            return Ok(HeldSound::Silent);
        };
        let Some(mut input) = Http::held(address, from, size)? else {
            return Ok(HeldSound::Gone);
        };
        // The engine breaks off where it holds no more.
        let (part, is_whole) = match &self.map {
            Map::Clusters(clusters) => {
                // What comes after the part can still be on its way, and nobody has to wait for that.
                let end = clusters.on_clock(wanted.end);
                let mut frames = Vec::new();
                let mut is_whole = false;
                for frame in clusters.blocks(&mut input) {
                    is_whole = frame.ticks >= end;
                    if is_whole {
                        break;
                    }
                    frames.push(frame);
                }
                is_whole |= input.limit() == 0;
                (
                    clusters.part(frames.into_iter(), wanted.start, length),
                    is_whole,
                )
            }
            Map::Samples(samples) => {
                // Its pieces are read one after the other later, so first they have to be here. The pictures between them
                // are much more, and nobody keeps those.
                let count = readable(&pieces, from, from + input.limit());
                let part = samples.read(Box::new(input), from, pieces);
                let part = part.map(|part| {
                    let rest: Vec<Frame> = part.rest.collect();
                    let is_whole = rest.len() + 1 == count;
                    let rest = Box::new(rest.into_iter());
                    (Part { rest, ..part }, is_whole)
                });
                match part {
                    Ok((part, is_whole)) => (Ok(part), is_whole),
                    Err(error) => (Err(error), count == 0),
                }
            }
        };
        Ok(match part {
            Ok(part) if is_whole => HeldSound::Sound(part),
            Ok(part) => HeldSound::Cut(part),
            Err(_) if is_whole => HeldSound::Silent,
            Err(_) => HeldSound::Gone,
        })
    }

    /// Asks for a part, and comes back with its first sound.
    pub fn part(&self, start: f64, length: f64) -> anyhow::Result<Part> {
        let is_broken = Arc::new(AtomicBool::new(false));
        match self.read(start, length, &is_broken)? {
            Ok(part) => Ok(Part { is_broken, ..part }),
            Err(error) if is_broken.load(Ordering::Relaxed) => Err(error),
            Err(error) => Err(error.context(NoSound)),
        }
    }

    /// The same, but it tells apart a file that can't be asked from a part that has no sound in it.
    fn read(
        &self,
        start: f64,
        length: f64,
        is_broken: &Arc<AtomicBool>,
    ) -> anyhow::Result<anyhow::Result<Part>> {
        let pieces = match &self.map {
            Map::Clusters(_) => Vec::new(),
            Map::Samples(samples) => samples.part(start, length),
        };
        let (from, to) = match &self.map {
            Map::Clusters(clusters) => clusters.range(start, length),
            Map::Samples(_) => range(&pieces),
        };
        let to = to.min(self.source.size());
        if to <= from {
            return Ok(Err(anyhow!("no sound there")));
        }
        let input: Box<dyn Read + Send> = Box::new(Watched {
            input: self.source.stream(from, to - from)?,
            is_broken: is_broken.clone(),
        });
        Ok(match &self.map {
            Map::Clusters(clusters) => clusters.part(clusters.blocks(input), start, length),
            Map::Samples(samples) => samples.read(input, from, pieces),
        })
    }
}

/// Whoever looks for sound only sees that nothing more comes. This remembers that it was the connection that broke.
struct Watched {
    input: Box<dyn Read + Send>,
    is_broken: Arc<AtomicBool>,
}

impl Read for Watched {
    fn read(&mut self, to: &mut [u8]) -> io::Result<usize> {
        let read = self.input.read(to);
        if read
            .as_ref()
            .is_err_and(|error| error.kind() != io::ErrorKind::Interrupted)
        {
            self.is_broken.store(true, Ordering::Relaxed);
        }
        read
    }
}

impl Clusters {
    /// Whether everything that is needed is there.
    pub fn is_complete(&self) -> bool {
        let is_track = (1..=MOST_TRACK).contains(&self.number);
        is_track && self.scale > 0 && !self.points.is_empty()
    }

    fn tick(&self) -> f64 {
        self.scale as f64 / 1e9
    }

    /// What the clock of the file shows at a time of the film.
    fn on_clock(&self, time: f64) -> u64 {
        ((time.max(0.0) / self.tick()) as u64).saturating_add(self.zero)
    }

    fn range(&self, start: f64, length: f64) -> (u64, u64) {
        let index = |time: f64| self.points.partition_point(|point| point.0 <= time);
        let first = index(start - NEAR).saturating_sub(1);
        let last = self.points.get(index(start + length + NEAR));
        (
            self.points.get(first).map_or(0, |point| point.1),
            last.map_or(self.end, |point| point.1),
        )
    }

    fn blocks<R: Read>(&self, input: R) -> Blocks<BufReader<R>> {
        Blocks {
            input: BufReader::with_capacity(1 << 16, input),
            track: self.number,
            cluster: None,
            clock: (self.tick(), self.zero),
            watcher: Watcher::new(&self.captions, &self.basket),
        }
    }

    fn part(
        &self,
        mut blocks: impl Iterator<Item = Frame> + Send + 'static,
        start: f64,
        length: f64,
    ) -> anyhow::Result<Part> {
        let (from, to) = (self.on_clock(start), self.on_clock(start + length));
        let first = blocks
            .find(|frame| frame.ticks >= from)
            .context("no sound where the index says")?;
        let zero = first.ticks;
        Ok(Part {
            is_broken: Arc::default(),
            start: (zero - self.zero) as f64 * self.tick(),
            head: head(self.scale, &self.entry),
            track: self.number,
            first: Frame { ticks: 0, ..first },
            rest: Box::new(
                blocks
                    .take_while(move |frame| frame.ticks < to)
                    .map(move |frame| Frame {
                        ticks: frame.ticks.saturating_sub(zero),
                        ..frame
                    }),
            ),
        })
    }
}

/// Finds the pieces of one track in a stream of clusters.
struct Blocks<R> {
    input: R,
    track: u64,
    /// The time of the cluster that is read now.
    cluster: Option<u64>,
    /// How long a tick of the file is, in seconds, and what its clock shows when the film starts.
    clock: (f64, u64),
    watcher: Watcher,
}

impl<R: Read> Blocks<R> {
    /// The time of a piece in the film, in seconds.
    fn time(&self, ticks: u64) -> f64 {
        (ticks as f64 - self.clock.1 as f64) * self.clock.0
    }

    /// The next piece of the track, and nothing at the end or when the connection breaks.
    fn read(&mut self) -> io::Result<Option<Frame>> {
        loop {
            let (id, _) = number(&mut self.input, true)?;
            let (size, _) = number(&mut self.input, false)?;
            let id = u32::try_from(id).unwrap_or(0);
            if self.cluster.is_none() && id != CLUSTER {
                return Ok(None);
            }
            match id {
                // What is in them comes next.
                CLUSTER => self.cluster = Some(0),
                BLOCK_GROUP => {}
                CLUSTER_TIMESTAMP if size <= 8 => {
                    let mut time = [0; 8];
                    self.input.read_exact(&mut time[8 - size as usize..])?;
                    self.cluster = Some(u64::from_be_bytes(time));
                }
                BLOCK | SIMPLE_BLOCK => {
                    let (track, length) = number(&mut self.input, false)?;
                    let mut start = [0; 3];
                    self.input.read_exact(&mut start)?;
                    let size = size.saturating_sub(length + 3);
                    let later = i64::from(i16::from_be_bytes([start[0], start[1]]));
                    let ticks = self.cluster.unwrap_or(0).saturating_add_signed(later);
                    if track != self.track {
                        self.watcher.line(track, self.time(ticks), size);
                        skip(&mut self.input, size)?;
                        continue;
                    }
                    if size > MOST_FRAME {
                        return Ok(None);
                    }
                    let mut data = vec![0; size as usize];
                    self.input.read_exact(&mut data)?;
                    self.watcher.reached(self.time(ticks));
                    return Ok(Some(Frame {
                        ticks,
                        // How the piece is divided stays, and every piece of sound can be the first one.
                        flags: start[2] & 0x06 | 0x80,
                        data,
                    }));
                }
                BLOCK_DURATION if size <= 8 => {
                    let mut length = [0; 8];
                    self.input.read_exact(&mut length[8 - size as usize..])?;
                    let length = u64::from_be_bytes(length) as f64 * self.clock.0;
                    self.watcher.lasts(length);
                }
                _ => skip(&mut self.input, size)?,
            }
        }
    }
}

impl<R: Read> Iterator for Blocks<R> {
    type Item = Frame;
    fn next(&mut self) -> Option<Frame> {
        self.read().ok().flatten()
    }
}

/// A number whose first byte tells how long it is, and that length. The name of an element keeps that mark.
fn number(input: &mut impl Read, is_name: bool) -> io::Result<(u64, u64)> {
    let mut first = [0];
    input.read_exact(&mut first)?;
    let length = first[0].leading_zeros() as usize + 1;
    if length > 8 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut bytes = [0; 8];
    bytes[8 - length] = first[0];
    input.read_exact(&mut bytes[9 - length..])?;
    let value = u64::from_be_bytes(bytes);
    let mark = 1 << (7 * length);
    Ok((
        if is_name { value } else { value & (mark - 1) },
        length as u64,
    ))
}

fn skip(input: &mut impl Read, size: u64) -> io::Result<()> {
    let skipped = io::copy(&mut input.take(size), &mut io::sink())?;
    if skipped < size {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    Ok(())
}

impl Samples {
    /// When every piece of the track comes, and where it is.
    pub fn places(&self) -> impl Iterator<Item = (f64, u64)> + '_ {
        self.pieces().map(|piece| (piece.time, piece.offset))
    }

    /// Every piece of the track, in the order of its clock.
    fn pieces(&self) -> impl Iterator<Item = Piece> + '_ {
        let mut lengths = self.lengths.iter().copied();
        let (mut left, mut length) = (0, 0);
        let mut ticks = 0u64;
        let mut runs = self.runs.iter().copied().peekable();
        let mut in_chunk = 0;
        let mut first = 0;
        let chunks = self.chunks.iter().enumerate();
        let places = chunks.flat_map(move |(index, start)| {
            while let Some((_, count)) = runs.next_if(|run| run.0 as usize <= index + 1) {
                in_chunk = count as usize;
            }
            let mut offset = *start;
            let from = first;
            first += in_chunk;
            (from..first).map_while(move |piece| {
                let size = match &self.sizes {
                    Sizes::Same(size) => *size,
                    Sizes::Each(sizes) => *sizes.get(piece)?,
                };
                offset = offset.saturating_add(u64::from(size));
                Some((offset - u64::from(size), size))
            })
        });
        places.take(MOST_PIECES).map_while(move |(offset, size)| {
            while left == 0 {
                (left, length) = lengths.next()?;
            }
            left -= 1;
            let time = ticks as f64 / self.ticks_per_second + self.delay;
            ticks += u64::from(length);
            Some(Piece { time, offset, size })
        })
    }

    fn part(&self, start: f64, length: f64) -> Vec<Piece> {
        self.pieces()
            .skip_while(|piece| piece.time < start)
            .take_while(|piece| piece.time < start + length)
            .take(MOST_IN_PART)
            .collect()
    }

    fn read(
        &self,
        mut input: Box<dyn Read + Send>,
        mut position: u64,
        pieces: Vec<Piece>,
    ) -> anyhow::Result<Part> {
        let start = pieces.first().context("no sound there")?.time;
        let mut pieces = pieces.into_iter();
        let mut rest = iter::from_fn(move || {
            let piece = pieces.next()?;
            if u64::from(piece.size) > MOST_FRAME {
                return None;
            }
            skip(&mut input, piece.offset.checked_sub(position)?).ok()?;
            let mut data = vec![0; piece.size as usize];
            input.read_exact(&mut data).ok()?;
            position = piece.end();
            Some(Frame {
                ticks: ((piece.time - start) * 1000.0).round() as u64,
                flags: 0x80,
                data,
            })
        });
        Ok(Part {
            is_broken: Arc::default(),
            start,
            head: head(1_000_000, &self.entry),
            track: 1,
            first: rest.next().context("the sound did not come")?,
            rest: Box::new(rest),
        })
    }
}

impl Piece {
    fn end(&self) -> u64 {
        self.offset.saturating_add(u64::from(self.size))
    }
}

/// How many of them can be read, one after the other from `position` on. A file can end before its last ones.
fn readable(pieces: &[Piece], mut position: u64, end: u64) -> usize {
    let is_next = |piece: &&Piece| {
        let is_after = piece.offset >= position && piece.end() <= end;
        position = piece.end();
        is_after && u64::from(piece.size) <= MOST_FRAME
    };
    pieces.iter().take_while(is_next).count()
}

/// From the first to the last byte of some pieces.
fn range(pieces: &[Piece]) -> (u64, u64) {
    let first = pieces.iter().map(|piece| piece.offset).min();
    let last = pieces.iter().map(Piece::end).max();
    (first.unwrap_or(0), last.unwrap_or(0))
}

impl Part {
    /// Writes a film file with nothing but this sound. It ends early when the connection breaks.
    pub fn write(self, mut sink: impl Write) -> io::Result<()> {
        sink.write_all(&self.head)?;
        let track = match u8::try_from(self.track) {
            Ok(track @ 0..=0x7E) => vec![0x80 | track],
            _ => (self.track as u16 | 0x4000).to_be_bytes().to_vec(),
        };
        for frame in iter::once(self.first).chain(self.rest) {
            let block = [&track[..], &[0, 0, frame.flags], &frame.data].concat();
            let cluster = [
                value(CLUSTER_TIMESTAMP, frame.ticks),
                element(SIMPLE_BLOCK, &block),
            ];
            sink.write_all(&element(CLUSTER, &cluster.concat()))?;
        }
        Ok(())
    }
}

/// The start of a Matroska file with one track.
fn head(scale: u64, entry: &[u8]) -> Vec<u8> {
    let mut segment = SEGMENT.to_be_bytes().to_vec();
    // Nobody knows yet how long it will be.
    segment.extend([0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]);
    [
        element(FILE_HEAD, &element(FILE_KIND, b"matroska")),
        segment,
        element(INFO, &value(TIMESTAMP_SCALE, scale)),
        element(TRACKS, &element(TRACK_ENTRY, entry)),
    ]
    .concat()
}

/// What a Matroska file says about a track of sound.
pub fn entry(codec: &str, private: &[u8], frequency: f64, channels: u16) -> Vec<u8> {
    let sound = [
        element(SAMPLING_FREQUENCY, &frequency.to_be_bytes()),
        value(CHANNELS, u64::from(channels)),
    ];
    let mut parts = vec![
        value(TRACK_NUMBER, 1),
        value(TRACK_ID, 1),
        value(TRACK_TYPE, SOUND_TRACK),
        element(CODEC_ID, codec.as_bytes()),
        element(AUDIO, &sound.concat()),
    ];
    if !private.is_empty() {
        parts.push(element(CODEC_PRIVATE, private));
    }
    parts.concat()
}

pub fn element(id: u32, content: &[u8]) -> Vec<u8> {
    let name = id.to_be_bytes();
    let mut data: Vec<u8> = name.iter().copied().skip_while(|byte| *byte == 0).collect();
    data.extend((1u64 << 56 | content.len() as u64).to_be_bytes());
    data.extend(content);
    data
}

pub fn value(id: u32, number: u64) -> Vec<u8> {
    element(id, &number.to_be_bytes())
}

/// The codec of an MP4 track, as Matroska calls it, with what the decoder has to know.
pub fn codec(description: &[u8]) -> anyhow::Result<Vec<u8>> {
    let word = |at: usize| -> anyhow::Result<u16> {
        let bytes = description.get(at..at + 2).context("a short track")?;
        Ok(u16::from_be_bytes([bytes[0], bytes[1]]))
    };
    let kind = description.get(4..8).context("a short track")?;
    let more = match word(16)? {
        0 => 36,
        1 => 52,
        _ => bail!("a track of another kind"),
    };
    let (channels, frequency) = (word(24)?, f64::from(word(32)?));
    let (name, private) = match kind {
        b"mp4a" => {
            let boxes = description.get(more..).context("a short track")?;
            let at = boxes.windows(4).position(|name| name == b"esds");
            let config = at.and_then(|at| boxes.get(at + 8..));
            let (kind, private) = config.and_then(decoder).context("no codec")?;
            match kind {
                0x40 | 0x66..=0x68 => ("A_AAC", private),
                0x69 | 0x6B => ("A_MPEG/L3", &[][..]),
                0xA5 => ("A_AC3", &[][..]),
                0xA6 => ("A_EAC3", &[][..]),
                0xA9 => ("A_DTS", &[][..]),
                _ => bail!("another codec"),
            }
        }
        b"ac-3" => ("A_AC3", &[][..]),
        b"ec-3" => ("A_EAC3", &[][..]),
        b"dtsc" | b"dtse" | b"dtsh" | b"dtsl" => ("A_DTS", &[][..]),
        b".mp3" => ("A_MPEG/L3", &[][..]),
        _ => bail!("another codec"),
    };
    Ok(entry(name, private, frequency, channels))
}

/// Which codec it is, and what its decoder has to know.
fn decoder(mut data: &[u8]) -> Option<(u8, &[u8])> {
    let mut kind = None;
    loop {
        let (tag, rest) = data.split_first()?;
        let mut size = 0usize;
        let mut length = 0;
        for byte in rest.iter().take(4) {
            size = size << 7 | usize::from(byte & 0x7F);
            length += 1;
            if byte & 0x80 == 0 {
                break;
            }
        }
        let content = rest.get(length..)?;
        match tag {
            // The stream, which can depend on another one. Nobody uses that.
            3 => data = content.get(3..)?,
            4 => {
                kind = content.first().copied();
                data = content.get(13..)?;
                // Some codecs need nothing else.
                if size <= 13 {
                    return Some((kind?, &[]));
                }
            }
            5 => return Some((kind?, content.get(..size)?)),
            _ => return None,
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::{
        super::{
            embedded,
            source::{Bytes, Reader},
        },
        *,
    };
    use std::{
        convert::TryInto,
        sync::{
            atomic::{AtomicUsize, Ordering},
            Arc,
        },
    };

    /// Every piece of sound is so long, in milliseconds.
    const LENGTH: u64 = 32;
    const SECONDS: u64 = 40;
    /// The clock of the Matroska film shows this when it starts.
    const ZERO: u64 = 500;

    /// A piece of sound that tells its number.
    fn sound(index: u64) -> Vec<u8> {
        let mut data = index.to_be_bytes().to_vec();
        data.resize(40 + index as usize % 7, 0xAA);
        data
    }

    fn block(track: u8, later: u64, data: &[u8]) -> Vec<u8> {
        let time = (later as i16).to_be_bytes();
        [&[0x80 | track], &time[..], &[0], data].concat()
    }

    /// A drawn and a written subtitle have a line of two seconds here, in every five seconds.
    const LINE: u64 = 1200;

    /// Two seconds of picture and sound in every cluster. The index knows every second one of them, and no subtitle.
    fn matroska() -> Vec<u8> {
        let track = |number, kind, codec: &[u8]| {
            let parts = [
                value(TRACK_NUMBER, number),
                value(TRACK_TYPE, kind),
                element(CODEC_ID, codec),
            ];
            element(TRACK_ENTRY, &parts.concat())
        };
        let mut segment = [
            element(INFO, &value(TIMESTAMP_SCALE, 1_000_000)),
            element(
                TRACKS,
                &[
                    track(1, 1, b"V"),
                    track(2, 2, b"A_AC3"),
                    track(3, 0x11, b"S_HDMV/PGS"),
                    track(4, 0x11, b"S_TEXT/UTF8"),
                ]
                .concat(),
            ),
        ]
        .concat();
        let mut cues = Vec::new();
        for cluster in 0..SECONDS / 2 {
            let start = cluster * 2000;
            let mut parts = vec![
                value(CLUSTER_TIMESTAMP, ZERO + start),
                element(SIMPLE_BLOCK, &block(1, 0, &[7; 5000])),
            ];
            let first = start.div_ceil(LENGTH);
            for index in first..(start + 2000).div_ceil(LENGTH) {
                let block = block(2, index * LENGTH - start, &sound(index));
                parts.push(if index % 2 == 0 {
                    element(SIMPLE_BLOCK, &block)
                } else {
                    element(BLOCK_GROUP, &element(BLOCK, &block))
                });
                let now =
                    (index * LENGTH..(index + 1) * LENGTH).filter(|time| time - time % 5 == *time);
                for time in now {
                    let drawn = |size: usize| {
                        element(
                            SIMPLE_BLOCK,
                            &super::tests::block(3, time - start, &vec![1; size]),
                        )
                    };
                    if time % 5000 == LINE {
                        let written = [
                            element(BLOCK, &super::tests::block(4, time - start, b"Hello")),
                            value(BLOCK_DURATION, 2000),
                        ];
                        parts.push(drawn(3000));
                        parts.push(element(BLOCK_GROUP, &written.concat()));
                    } else if time % 5000 == LINE + 2000 {
                        parts.push(drawn(30));
                    }
                }
            }
            if cluster % 2 == 0 {
                let place = [value(0xF7, 1), value(0xF1, segment.len() as u64)];
                let point = [value(0xB3, ZERO + start), element(0xB7, &place.concat())];
                cues.push(element(0xBB, &point.concat()));
            }
            segment.extend(element(CLUSTER, &parts.concat()));
        }
        // The index is at the end, and the start tells where.
        let seek = |at: usize| {
            let place = [
                element(0x53AB, &0x1C53_BB6B_u32.to_be_bytes()),
                value(0x53AC, at as u64),
            ];
            element(0x114D_9B74, &element(0x4DBB, &place.concat()))
        };
        let before = seek(0).len();
        for cue in &mut cues {
            // Everything lies behind the element that tells the place of the index.
            let at = cue.len() - 8;
            let place = u64::from_be_bytes(cue[at..].try_into().unwrap()) + before as u64;
            cue.splice(at.., place.to_be_bytes());
        }
        let segment = [
            seek(before + segment.len()),
            segment,
            element(0x1C53_BB6B, &cues.concat()),
        ];
        let head = element(FILE_HEAD, b"head");
        [head, element(SEGMENT, &segment.concat())].concat()
    }

    /// What an engine does with a request for something that it holds.
    #[derive(Clone, Copy, PartialEq)]
    pub enum Answer {
        Whole,
        /// It forgot the part.
        Gone,
        /// It forgot the last part of it.
        BreaksOff,
        /// It holds the film only from the cluster with this number on, because the player jumped there.
        Since(usize),
    }

    /// A film in the memory of an engine, which answers one request after the other as told and then with all of it.
    /// Also what the player holds of the film: everything. And how often the engine was asked.
    pub fn film(answers: &'static [Answer]) -> (Keeper, Direct, Held, Arc<AtomicUsize>) {
        engine(matroska(), answers)
    }

    fn engine(
        file: Vec<u8>,
        answers: &'static [Answer],
    ) -> (Keeper, Direct, Held, Arc<AtomicUsize>) {
        use std::{io::BufRead, net::TcpListener, thread};

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/film?held", listener.local_addr().unwrap());
        let direct = open(file.clone()).unwrap();
        let clusters = match &direct.map {
            Map::Clusters(clusters) => clusters.points.clone(),
            Map::Samples(_) => Vec::new(),
        };
        let asked = Arc::new(AtomicUsize::new(0));
        let count = asked.clone();
        thread::spawn(move || {
            for (ask, mut stream) in listener.incoming().flatten().enumerate() {
                count.fetch_add(1, Ordering::SeqCst);
                let mut lines = BufReader::new(&stream).lines().map(Result::unwrap);
                assert!(lines.next().unwrap().starts_with("GET /film?held "));
                let headers: Vec<_> = lines.take_while(|line| !line.is_empty()).collect();
                let range = headers.iter().find_map(|line| {
                    let line = line.to_ascii_lowercase();
                    let (from, to) = line.strip_prefix("range: bytes=")?.split_once('-')?;
                    Some((from.parse::<usize>().ok()?, to.parse::<usize>().ok()?))
                });
                let (from, to) = range.unwrap();
                let to = to.min(file.len() - 1);
                let answer = answers.get(ask).copied().unwrap_or(Answer::Whole);
                let is_before = |cluster: usize| (from as u64) < clusters[cluster].1;
                if matches!(answer, Answer::Since(cluster) if is_before(cluster))
                    || answer == Answer::Gone
                {
                    let gone =
                        "HTTP/1.1 409 Conflict\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                    stream.write_all(gone.as_bytes()).unwrap();
                    continue;
                }
                write!(
                    stream,
                    "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {from}-{to}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    file.len(),
                    to - from + 1
                ).unwrap();
                let end = if answer == Answer::BreaksOff {
                    from + (to - from) * 6 / 10
                } else {
                    to + 1
                };
                stream.write_all(&file[from..end]).unwrap();
            }
        });
        let held = Held {
            start: 0.0,
            end: SECONDS as f64,
        };
        (Keeper::Engine(address), direct, held, asked)
    }

    fn mp4_box(name: &[u8; 4], parts: &[&[u8]]) -> Vec<u8> {
        let content = parts.concat();
        let size = (8 + content.len() as u32).to_be_bytes();
        [&size[..], name, &content].concat()
    }

    fn words(words: &[u32]) -> Vec<u8> {
        words.iter().flat_map(|word| word.to_be_bytes()).collect()
    }

    /// The first chunks hold three pieces of sound, and the others five, always with some picture between them. The
    /// sound starts half a second after the picture.
    fn mp4() -> Vec<u8> {
        let count = SECONDS * 1000 / LENGTH;
        let mut file = mp4_box(b"ftyp", &[b"isom"]);
        let (mut data, mut chunks, mut index) = (Vec::new(), Vec::new(), 0);
        while index < count {
            data.extend([7; 900]);
            chunks.push((file.len() + 8 + data.len()) as u32);
            let more = if chunks.len() <= 4 { 3 } else { 5 };
            for index in index..(index + more).min(count) {
                data.extend(sound(index));
            }
            index += more;
        }
        file.extend(mp4_box(b"mdat", &[&data]));
        let sizes: Vec<u32> = (0..count).map(|index| sound(index).len() as u32).collect();
        let mut description = vec![0; 36];
        description[..8].copy_from_slice(b"\0\0\0\x24ac-3");
        description[25] = 6;
        description[32..34].copy_from_slice(&48_000u16.to_be_bytes());
        let table = [
            mp4_box(b"stsd", &[&words(&[0, 1]), &description]),
            mp4_box(b"stts", &[&words(&[0, 1, count as u32, 1536])]),
            mp4_box(b"stsc", &[&words(&[0, 2, 1, 3, 1, 5, 5, 1])]),
            mp4_box(b"stsz", &[&words(&[0, 0, count as u32]), &words(&sizes)]),
            mp4_box(
                b"stco",
                &[&words(&[0, chunks.len() as u32]), &words(&chunks)],
            ),
        ];
        let table = mp4_box(b"minf", &[&mp4_box(b"stbl", &[&table.concat()])]);
        let clock = mp4_box(b"mdhd", &[&words(&[0, 0, 0, 48_000, 0, 0])]);
        let kind = mp4_box(b"hdlr", &[&words(&[0, 0]), b"soun"]);
        let media = mp4_box(b"mdia", &[&clock, &kind, &table]);
        let edits = words(&[0, 2, 500, u32::MAX, 1, 0, 0, 1]);
        let edits = mp4_box(b"edts", &[&mp4_box(b"elst", &[&edits])]);
        let clock = mp4_box(b"mvhd", &[&words(&[0, 0, 0, 1000])]);
        let track = mp4_box(b"trak", &[&edits, &media]);
        file.extend(mp4_box(b"moov", &[&clock, &track]));
        file
    }

    fn open(file: Vec<u8>) -> anyhow::Result<Direct> {
        let contents = embedded::read(Reader::new(Bytes(file), Vec::new()), 0)?;
        contents.sound.context("no sound")
    }

    /// What is in the small file: the time and the number of every piece.
    fn pieces(direct: &Direct, start: f64, length: f64) -> anyhow::Result<(f64, Vec<(u64, u64)>)> {
        let part = direct.part(start, length)?;
        let (start, track, head) = (part.start, part.track, part.head.len());
        let mut file = Vec::new();
        part.write(&mut file)?;
        let blocks = Blocks {
            input: &file[head..],
            track,
            cluster: None,
            clock: (1.0, 0),
            watcher: Watcher::new(&[], &Basket::default()),
        };
        let number = |data: &[u8]| u64::from_be_bytes(data[..8].try_into().unwrap());
        let pieces = blocks.map(|frame| (frame.ticks, number(&frame.data)));
        Ok((start, pieces.collect()))
    }

    #[test]
    fn who_reads_the_sound_passes_the_lines_too() {
        use super::super::passed::Lines;

        let near = |times: &[f64], wanted: &[f64]| {
            let same = |(a, b): (&f64, &f64)| (a - b).abs() < 1e-6;
            times.len() == wanted.len() && times.iter().zip(wanted).all(same)
        };
        for is_held in [true, false] {
            let (keeper, direct, ..) = film(&[]);
            if is_held {
                let _ = direct.kept(&keeper, &(10.0..24.0)).unwrap();
            } else {
                direct.part(10.0, 14.0).unwrap().write(io::sink()).unwrap();
            }
            let passed = direct.passed();
            // It begins with the cluster before the part, and nothing between two parts is left out.
            assert!((7.9..8.1).contains(&passed[0].from), "{:?}", passed[0].from);
            assert!(passed.windows(2).all(|two| two[0].until == two[1].from));
            assert!(passed.last().unwrap().until > 22.0);
            let all = |track: u64, of: fn(&super::super::passed::Changes) -> &Vec<f64>| {
                let times = passed
                    .iter()
                    .flat_map(|one| of(&one.tracks[&track]).clone());
                times.filter(|time| *time < 22.0).collect::<Vec<f64>>()
            };
            for track in [3, 4] {
                assert!(near(&all(track, |one| &one.shows), &[11.2, 16.2, 21.2]));
                assert!(near(
                    &all(track, |one| &one.clears),
                    &[8.2, 13.2, 18.2][track as usize - 3..]
                ));
            }
            assert!(direct.passed().is_empty());
            let mut lines = Lines::default();
            passed.iter().for_each(|one| lines.add(one));
            assert_eq!(lines.says(0.0, 1875).len(), 2);
        }
    }

    #[test]
    fn hears_what_is_held_up_to_its_last_second() {
        let held = |end| Held { start: 0.0, end };
        // The index knows only the clusters at 0, 4, 8 and so on, and nobody waits for the next one of them.
        for direct in [open(matroska()).unwrap(), open(mp4()).unwrap()] {
            assert_eq!(direct.arrived(held(30.5)).unwrap(), held(29.5));
            assert!(direct.arrived(held(0.9)).is_none());
        }
    }

    #[test]
    fn does_not_wait_for_what_comes_after_a_held_part() {
        use std::{io::BufRead, net::TcpListener, thread, time::Instant};

        let file = matroska();
        let direct = open(file.clone()).unwrap();
        let Map::Clusters(clusters) = &direct.map else {
            panic!("no clusters");
        };
        // The index knows the cluster at 20 next, but the player got the film only up to a moment after 18.
        let (from, to) = clusters.range(8.0, 9.0);
        let here = from + (to - from) * 9 / 10;
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let engine = Keeper::Engine(format!(
            "http://{}/film?held",
            listener.local_addr().unwrap()
        ));
        thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let lines = BufReader::new(&stream).lines().map(Result::unwrap);
            lines.take_while(|line| !line.is_empty()).for_each(drop);
            write!(
                stream,
                "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\n\r\n",
                to - from
            )
            .unwrap();
            stream
                .write_all(&file[from as usize..here as usize])
                .unwrap();
            // The rest is on its way for as long as the film takes.
            thread::sleep(std::time::Duration::from_secs(5));
        });
        let asked = Instant::now();
        let sound = direct.kept(&engine, &(8.0..17.0)).unwrap();
        assert!(matches!(sound, HeldSound::Sound(_)));
        assert!(asked.elapsed().as_secs_f64() < 3.0);
    }

    #[test]
    fn starts_what_is_held_after_a_jump_with_the_cluster_of_the_player() {
        let held = |start| Held { start, end: 34.0 };
        let direct = open(matroska()).unwrap();
        let Map::Clusters(clusters) = &direct.map else {
            panic!("the film has clusters");
        };
        // The player began with the cluster at 8, a moment before or after its time. A part is read from one cluster
        // early, so the first part starts where that one is the cluster of the player.
        for start in [7.8, 8.0, 8.2] {
            let part = direct.arrived(held(start)).unwrap();
            assert!((part.start - 9.001).abs() < 1e-6 && part.end == 33.0);
            assert_eq!(clusters.range(part.start, 10.0).0, clusters.points[2].1);
        }
        // Further into a cluster its beginning may be gone already, so the next one counts.
        assert!((direct.arrived(held(8.5)).unwrap().start - 13.001).abs() < 1e-6);
        // But the first cluster is where the film itself begins: its sound may start late.
        let part = direct.arrived(held(0.5)).unwrap();
        assert!(part.start == 0.5 && clusters.range(part.start, 10.0).0 == clusters.points[0].1);
        // A part that ends before another one reads none of the clusters that the other one reads.
        let other = clusters.range(17.001, 10.0).0;
        assert!(clusters.range(0.0, direct.before(17.001)).1 <= other);
        assert!(clusters.range(0.0, 17.001).1 > other);
        // After the last cluster nothing surely came.
        assert!(direct.arrived(held(33.0)).is_none());
        // And the engine gives it: it holds nothing before that cluster.
        let (keeper, direct, held, asked) = film(&[Answer::Since(2)]);
        let part = direct.arrived(Held { start: 8.0, ..held }).unwrap();
        let sound = direct
            .kept(&keeper, &(part.start..part.start + 10.0))
            .unwrap();
        assert!(matches!(sound, HeldSound::Sound(_)) && asked.load(Ordering::SeqCst) == 1);
    }

    #[test]
    fn a_part_of_a_file_without_sound_is_silent() {
        for direct in [open(matroska()).unwrap(), open(mp4()).unwrap()] {
            let after = SECONDS as f64 + 60.0;
            let sound = direct.kept(&Keeper::File, &(after..after + 30.0)).unwrap();
            assert!(matches!(sound, HeldSound::Silent));
            let sound = direct.kept(&Keeper::File, &(0.0..10.0)).unwrap();
            assert!(matches!(sound, HeldSound::Sound(_)));
        }
    }

    #[test]
    fn shortens_a_heavy_part_to_what_the_engine_gives_at_once() {
        let engine = Keeper::Engine(String::new());
        let mut direct = open(matroska()).unwrap();
        let Map::Clusters(clusters) = &mut direct.map else {
            panic!("no clusters");
        };
        for (index, point) in clusters.points.iter_mut().enumerate() {
            point.1 = (index as u64 * 24) << 20;
        }
        clusters.end = (clusters.points.len() as u64 * 24) << 20;
        assert_eq!(direct.within(&engine, 5.0..7.0, 96 << 20), Some(5.0..7.0));
        // From the cluster at 4 up to the one at 20: four of them.
        let part = direct.within(&engine, 5.0..35.0, 96 << 20).unwrap();
        assert!(part.start == 5.0 && (part.end - 18.999).abs() < 1e-6);
        assert_eq!(direct.bytes(part.start, part.end - part.start), 96 << 20);
        // Not even one cluster fits. A file is read as it comes.
        assert!(direct.within(&engine, 5.0..35.0, 20 << 20).is_none());
        assert_eq!(
            direct.within(&Keeper::File, 5.0..35.0, 20 << 20),
            Some(5.0..35.0)
        );

        let direct = open(mp4()).unwrap();
        let all = direct.bytes(5.0, 30.0);
        assert_eq!(direct.within(&engine, 5.0..35.0, all), Some(5.0..35.0));
        let part = direct.within(&engine, 5.0..35.0, all / 2).unwrap();
        assert!(
            part.start == 5.0 && (19.0..21.0).contains(&part.end),
            "{:?}",
            part
        );
        assert!(direct.bytes(part.start, part.end - part.start) <= all / 2);
        assert!(direct.within(&engine, 5.0..35.0, 100).is_none());
    }

    #[test]
    fn counts_the_pieces_that_a_file_can_give() {
        let piece = |offset, size| Piece {
            time: 0.0,
            offset,
            size,
        };
        let pieces = [piece(100, 10), piece(150, 10), piece(160, 10)];
        assert_eq!(readable(&pieces, 100, 170), 3);
        // Its end is missing, and nobody has to wait for that.
        assert_eq!(readable(&pieces, 100, 165), 2);
        assert_eq!(readable(&pieces, 100, 105), 0);
        let back = [piece(100, 10), piece(160, 10), piece(150, 10)];
        assert_eq!(readable(&back, 100, 170), 2);
        assert_eq!(readable(&[piece(0, u32::MAX)], 0, u64::MAX), 0);
        assert_eq!(readable(&[], 0, 100), 0);
    }

    #[test]
    fn takes_the_sound_of_a_held_part_as_far_as_it_came() {
        for (file, start) in [(matroska(), 10.016), (mp4(), 10.004)] {
            let (engine, direct, _, asked) = engine(file, &[Answer::Gone, Answer::BreaksOff]);
            assert!(matches!(
                direct.kept(&engine, &(10.0..20.0)),
                Ok(HeldSound::Gone)
            ));
            let Ok(HeldSound::Cut(part)) = direct.kept(&engine, &(10.0..20.0)) else {
                panic!("nothing of it");
            };
            assert!((part.start - start).abs() < 1e-6, "{}", part.start);
            // Some seconds of it, and it does not look like all of it.
            let count = 1 + part.rest.count() as u64;
            assert!((2000..9500).contains(&(count * LENGTH)), "{}", count);
            let Ok(HeldSound::Sound(part)) = direct.kept(&engine, &(10.0..20.0)) else {
                panic!("no sound");
            };
            assert!((part.start - start).abs() < 1e-6, "{}", part.start);
            let mut small = Vec::new();
            part.write(&mut small).unwrap();
            assert!(small.len() > 5000);
            assert_eq!(asked.load(Ordering::SeqCst), 3);
            // The film ends at 40 seconds.
            assert!(matches!(
                direct.kept(&engine, &(50.0..60.0)),
                Ok(HeldSound::Silent)
            ));
            let nobody = Keeper::Engine("http://127.0.0.1:9/film?held".to_owned());
            assert!(direct.kept(&nobody, &(10.0..20.0)).is_err());
            // A file at hand is read like any other part, and the engine is not asked.
            let before = asked.load(Ordering::SeqCst);
            assert!(matches!(
                direct.kept(&Keeper::File, &(10.0..20.0)),
                Ok(HeldSound::Sound(_))
            ));
            assert_eq!(asked.load(Ordering::SeqCst), before);
        }
    }

    #[test]
    fn reads_the_sound_of_any_part_from_its_place() {
        for (file, delay) in [(matroska(), 0.0), (mp4(), 0.5)] {
            let size = file.len() as u64;
            let direct = open(file).unwrap();
            for from in [0.0, 1.0, 13.3, 38.0] {
                let (start, found) = pieces(&direct, from, 1.5).unwrap();
                let first = ((from - delay).max(0.0) * 1000.0 / LENGTH as f64).ceil() as u64;
                let heard = (first * LENGTH) as f64 / 1000.0 + delay;
                assert!((start - heard).abs() < 1e-6, "{} {}", start, heard);
                let last = ((from + 1.5 - delay) * 1000.0 / LENGTH as f64).ceil() as u64;
                let wanted: Vec<_> = (first..last)
                    .map(|index| ((index - first) * LENGTH, index))
                    .collect();
                assert_eq!(found, wanted);
            }
            // Only what lies around it is asked for.
            assert!(direct.bytes(13.3, 1.5) * 4 < size);
            assert!(direct.part(SECONDS as f64 + 3.0, 5.0).is_err());
        }
    }

    #[test]
    fn a_connection_that_breaks_gives_what_came() {
        for file in [matroska(), mp4()] {
            let mut direct = open(file.clone()).unwrap();
            let whole = pieces(&direct, 0.0, 30.0).unwrap().1.len();
            direct.source = Box::new(Bytes(file[..file.len() / 2].to_vec()));
            let some = pieces(&direct, 0.0, 30.0).unwrap().1.len();
            assert!((100..whole).contains(&some), "{} of {}", some, whole);
            direct.source = Box::new(Bytes(Vec::new()));
            assert!(direct.part(0.0, 30.0).is_err());
        }
    }

    #[test]
    fn does_not_trust_what_a_broken_file_says() {
        // Numbers that are always the same, so a failure comes again.
        let mut state = 0x9E37_79B9_7F4A_7C15u64;
        let mut random = |below: usize| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            (state >> 11) as usize % below
        };
        let mut heard = 0;
        for file in [matroska(), mp4()] {
            // Everything but the picture and the sound.
            let size = file.len();
            let interesting = [0..600, size - 2500..size];
            for _ in 0..1500 {
                let mut broken = file.clone();
                for _ in 0..=random(4) {
                    let range = interesting[random(2)].clone();
                    let at = range.start + random(range.len());
                    broken[at] = [0, 0xFF, 0x7F, random(256) as u8][random(4)];
                }
                let Ok(direct) = open(broken) else {
                    continue;
                };
                for start in [0.0, 20.0, 1e9] {
                    direct.bytes(start, 5.0);
                    if let Ok(part) = direct.part(start, 5.0) {
                        let mut small = Vec::new();
                        part.write(&mut small).unwrap();
                        assert!(small.len() < size * 40, "{}", small.len());
                        heard += 1;
                    }
                }
            }
        }
        assert!(heard > 500, "{}", heard);
    }

    #[test]
    fn a_huge_piece_does_not_fill_the_memory() {
        let mut direct = open(mp4()).unwrap();
        let Map::Samples(samples) = &mut direct.map else {
            panic!("another map");
        };
        samples.sizes = Sizes::Same(u32::MAX);
        assert!(direct.part(1.0, 5.0).is_err());
        let mut direct = open(matroska()).unwrap();
        let Map::Clusters(clusters) = &mut direct.map else {
            panic!("another map");
        };
        assert!(clusters.is_complete());
        clusters.scale = 0;
        assert!(!clusters.is_complete());
        // Even then nothing breaks.
        assert!(direct.part(1.0, 5.0).is_err());
    }

    #[test]
    fn finds_the_codec_of_an_mp4() {
        let track = |kind: &[u8; 4], more: &[u8]| {
            let mut description = vec![0; 36];
            description[4..8].copy_from_slice(kind);
            description[25] = 2;
            description[32..34].copy_from_slice(&44_100u16.to_be_bytes());
            description.extend(more);
            codec(&description)
        };
        let config = |object: u8| {
            let decoder = [&[4, 17, object][..], &[0; 12], &[5, 2, 0x12, 0x10]].concat();
            [&b"\0\0\0\x24esds\0\0\0\0\x03\x19\0\0\0"[..], &decoder].concat()
        };
        let aac = track(b"mp4a", &config(0x40)).unwrap();
        assert_eq!(aac, entry("A_AAC", &[0x12, 0x10], 44_100.0, 2));
        let mp3 = track(b"mp4a", &config(0x6B)).unwrap();
        assert_eq!(mp3, entry("A_MPEG/L3", &[], 44_100.0, 2));
        assert!(track(b"mp4a", &config(0x20)).is_err());
        assert!(track(b"alac", &[]).is_err());
        // The box that tells the codec ends too early.
        for length in 0..config(0x40).len() {
            track(b"mp4a", &config(0x40)[..length]).ok();
        }
        assert!(track(b"mp4a", b"esds").is_err());
    }
}
