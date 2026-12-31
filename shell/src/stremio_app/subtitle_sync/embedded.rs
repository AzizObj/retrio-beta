//! Finds when the subtitles inside a video are shown and where its sound is, from the index of the file alone.
//! The index of a whole film is usually smaller than one second of its picture.

use super::{
    direct::{
        self, Clusters, Direct, Map, Samples, Sizes, CLUSTER, CLUSTER_TIMESTAMP, CODEC_ID, INFO,
        SEGMENT, SOUND_TRACK, TIMESTAMP_SCALE, TRACKS, TRACK_ENTRY, TRACK_NUMBER, TRACK_TYPE,
    },
    passed::{Basket, Captions},
    source::{Reader, Source},
    Cue,
};
use anyhow::{bail, Context};
use std::{collections::BTreeMap, convert::TryFrom};

const MAX_INDEX: u64 = 48 * 1024 * 1024;
const MAX_ELEMENTS: usize = 4096;

#[derive(Debug, Clone, PartialEq)]
pub struct Track {
    pub language: String,
    /// Pictures of text have no end time that we can trust.
    pub text: bool,
    pub cues: Vec<Cue>,
}

/// What the index of a video tells.
#[derive(Default)]
pub struct Contents {
    pub subtitles: Vec<Track>,
    /// The sound that the viewer hears, when it can be read at any place.
    pub sound: Option<Direct>,
    /// How big the file is, in bytes.
    pub size: u64,
    /// When the pictures come that need no other one, and where they are. The player begins at one of them.
    pub(super) pictures: Vec<(f64, u64)>,
}

/// What the index of either format has: the subtitles, the way to the sound, and the pictures.
type Index = (Vec<Track>, Option<Map>, Vec<(f64, u64)>);

/// `sound` is the number of the audio track that the viewer hears.
pub fn read(
    mut reader: Reader<impl Source + Send + Sync + 'static>,
    sound: usize,
) -> anyhow::Result<Contents> {
    let head = reader.read(0, 12)?;
    let (subtitles, map, pictures) = if head.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) {
        matroska(&mut reader, sound)?
    } else if head.get(4..8) == Some(b"ftyp") {
        mp4(&mut reader, sound)?
    } else {
        bail!("not a file with an index that we know")
    };
    let size = reader.size();
    let source = Box::new(reader.into_source());
    let sound = map.map(|map| Direct { source, map });
    Ok(Contents {
        subtitles,
        sound,
        size,
        pictures,
    })
}

/// Where the player begins to read when it opens a video at a time, in seconds.
pub fn place_of(
    reader: Reader<impl Source + Send + Sync + 'static>,
    time: f64,
) -> anyhow::Result<u64> {
    let pictures = read(reader, 0)?.pictures;
    let next = pictures.partition_point(|picture| picture.0 <= time);
    let last = pictures[..next].last();
    Ok(last.context("no picture before that time")?.1)
}

// Matroska

const SEEK_HEAD: u32 = 0x114D_9B74;
const SEEK: u32 = 0x4DBB;
const SEEK_ID: u32 = 0x53AB;
const SEEK_POSITION: u32 = 0x53AC;
const LANGUAGE: u32 = 0x22B59C;
const CUES: u32 = 0x1C53_BB6B;
const CUE_POINT: u32 = 0xBB;
const CUE_TIME: u32 = 0xB3;
const CUE_TRACK_POSITIONS: u32 = 0xB7;
const CUE_TRACK: u32 = 0xF7;
const CUE_CLUSTER_POSITION: u32 = 0xF1;
const CUE_DURATION: u32 = 0xB2;
const SUBTITLE_TRACK: u64 = 0x11;
const FLAG_FORCED: u32 = 0x55AA;
const DRAWN: &[u8] = b"S_HDMV/PGS";
/// The index knows a subtitle when it has at least so many of its lines.
const KNOWN_LINES: usize = 12;
/// So many subtitles without an index are watched. More of them say the same.
const MOST_CAPTIONS: usize = 6;

/// The id and the size of an element, and how long they are themselves. An unknown size is `None`.
fn element_head(data: &[u8]) -> Option<(u32, Option<u64>, usize)> {
    let id_length = data.first()?.leading_zeros() as usize + 1;
    if id_length > 4 {
        return None;
    }
    let id = data
        .get(..id_length)?
        .iter()
        .fold(0, |id, byte| id << 8 | u32::from(*byte));
    let first = *data.get(id_length)?;
    let size_length = first.leading_zeros() as usize + 1;
    if size_length > 8 {
        return None;
    }
    let bytes = data.get(id_length..id_length + size_length)?;
    let mask = (1u64 << (7 * size_length)) - 1;
    let size = bytes
        .iter()
        .fold(0u64, |size, byte| size << 8 | u64::from(*byte))
        & mask;
    Some((id, (size != mask).then_some(size), id_length + size_length))
}

/// The elements inside another one that is already in memory.
fn children(mut data: &[u8]) -> impl Iterator<Item = (u32, &[u8])> {
    std::iter::from_fn(move || {
        let (id, size, head) = element_head(data)?;
        let end = head.checked_add(usize::try_from(size?).ok()?)?;
        let content = data.get(head..end)?;
        data = &data[end..];
        Some((id, content))
    })
}

fn number(data: &[u8]) -> u64 {
    data.iter()
        .take(8)
        .fold(0, |value, byte| value << 8 | u64::from(*byte))
}

fn text(data: &[u8]) -> String {
    String::from_utf8_lossy(data)
        .trim_end_matches('\0')
        .to_owned()
}

fn matroska<S: Source>(reader: &mut Reader<S>, sound: usize) -> anyhow::Result<Index> {
    let (_, size, head) = element_head(reader.read(0, 16)?).context("no header")?;
    let mut position = head as u64 + size.context("no header size")?;
    let (id, _, head) = element_head(reader.read(position, 16)?).context("no segment")?;
    if id != SEGMENT {
        bail!("no segment");
    }
    let segment = position + head as u64;
    position = segment;

    let mut found: BTreeMap<u32, Vec<u8>> = BTreeMap::new();
    let mut seeks: BTreeMap<u32, u64> = BTreeMap::new();
    let mut first_cluster = 0;
    for _ in 0..MAX_ELEMENTS {
        let Some((id, size, head)) = element_head(reader.read(position, 16)?) else {
            break;
        };
        let content = position + head as u64;
        if id == CLUSTER {
            first_cluster = children(reader.read(content, 64)?)
                .find(|(id, _)| *id == CLUSTER_TIMESTAMP)
                .map_or(0, |(_, value)| number(value));
            break;
        }
        let size = size.context("an element without a size")?;
        match id {
            INFO | TRACKS | CUES => {
                found.insert(id, whole(reader, content, size)?);
            }
            SEEK_HEAD => {
                let list = whole(reader, content, size)?;
                for (_, seek) in children(&list).filter(|c| c.0 == SEEK) {
                    let find = |id| children(seek).find(|c| c.0 == id).map(|c| number(c.1));
                    if let (Some(id), Some(at)) = (find(SEEK_ID), find(SEEK_POSITION)) {
                        seeks.insert(id as u32, segment.saturating_add(at));
                    }
                }
            }
            _ => {}
        }
        position = content.saturating_add(size);
    }
    for wanted in [INFO, TRACKS, CUES] {
        if let (None, Some(at)) = (found.get(&wanted), seeks.get(&wanted)) {
            let (id, size, head) = element_head(reader.read(*at, 16)?).context("a broken index")?;
            if id == wanted {
                let data = whole(reader, at + head as u64, size.context("a broken index")?)?;
                found.insert(id, data);
            }
        }
    }

    let scale = found
        .get(&INFO)
        .and_then(|info| children(info).find(|c| c.0 == TIMESTAMP_SCALE))
        .map_or(1_000_000, |c| number(c.1));
    let nanoseconds = scale;
    let scale = scale as f64 / 1e9;
    let mut tracks = BTreeMap::new();
    let mut captions = Vec::new();
    let mut sounds = Vec::new();
    for (_, entry) in
        children(found.get(&TRACKS).context("no tracks")?).filter(|c| c.0 == TRACK_ENTRY)
    {
        let find = |id| children(entry).find(|c| c.0 == id).map(|c| c.1);
        let kind = find(TRACK_TYPE).map(number);
        if kind == Some(SOUND_TRACK) {
            sounds.push((find(TRACK_NUMBER).map_or(0, number), entry));
        }
        if kind != Some(SUBTITLE_TRACK) {
            continue;
        }
        let track = Track {
            // The default of the format.
            language: find(LANGUAGE).map_or("eng".to_owned(), text),
            text: find(CODEC_ID).is_some_and(|codec| codec.starts_with(b"S_TEXT")),
            cues: Vec::new(),
        };
        let number_of = find(TRACK_NUMBER).map_or(0, number);
        // Signs alone say nothing about the talk.
        if find(FLAG_FORCED).map_or(0, number) == 0 {
            let is_drawn = find(CODEC_ID).is_some_and(|codec| codec.starts_with(DRAWN));
            captions.push(Captions {
                number: number_of,
                is_drawn,
            });
        }
        tracks.insert(number_of, track);
    }
    let (mut points, mut pictures) = (Vec::new(), Vec::new());
    let cues = found.get(&CUES).map_or(&[][..], Vec::as_slice);
    for (_, point) in children(cues).filter(|c| c.0 == CUE_POINT) {
        let Some(time) = children(point).find(|c| c.0 == CUE_TIME) else {
            continue;
        };
        // The player also starts at zero, whatever the file says.
        let start = number(time.1).saturating_sub(first_cluster) as f64 * scale;
        for (_, at) in children(point).filter(|c| c.0 == CUE_TRACK_POSITIONS) {
            let find = |id| children(at).find(|c| c.0 == id).map(|c| number(c.1));
            let subtitle = find(CUE_TRACK).and_then(|id| tracks.get_mut(&id));
            if let Some(place) = find(CUE_CLUSTER_POSITION) {
                let point = (start, segment.saturating_add(place));
                points.push(point);
                if subtitle.is_none() {
                    pictures.push(point);
                }
            }
            if let Some(track) = subtitle {
                let duration = find(CUE_DURATION).unwrap_or(0) as f64 * scale;
                track.cues.push(Cue::new(start, start + duration));
            }
        }
    }
    for places in [&mut points, &mut pictures] {
        in_order(places);
    }
    captions.retain(|one| tracks[&one.number].cues.len() < KNOWN_LINES);
    // Most subtitles that people share come from an English one.
    captions.sort_by_key(|one| !tracks[&one.number].language.starts_with("en"));
    captions.truncate(MOST_CAPTIONS);
    let sound = sounds.get(sound).map(|(number, entry)| Clusters {
        scale: nanoseconds,
        zero: first_cluster,
        entry: entry.to_vec(),
        number: *number,
        points,
        end: reader.size(),
        captions,
        basket: Basket::default(),
    });
    let sound = sound.filter(Clusters::is_complete);
    let subtitles = finish(tracks.into_values());
    Ok((subtitles, sound.map(Map::Clusters), pictures))
}

fn whole<S: Source>(reader: &mut Reader<S>, offset: u64, size: u64) -> anyhow::Result<Vec<u8>> {
    if size > MAX_INDEX {
        bail!("the index is too big");
    }
    Ok(reader.read(offset, size)?.to_vec())
}

fn finish(tracks: impl Iterator<Item = Track>) -> Vec<Track> {
    tracks
        .map(|mut track| {
            track.cues.sort_by(|a, b| a.start.total_cmp(&b.start));
            track
                .cues
                .dedup_by(|b, a| (b.start - a.start).abs() < 0.001);
            track
        })
        .collect()
}

// MP4

fn boxes(mut data: &[u8]) -> impl Iterator<Item = (&[u8], &[u8])> {
    std::iter::from_fn(move || {
        let (size, head) = box_head(data)?;
        let end = match size {
            0 => data.len(),
            size => usize::try_from(size).ok()?,
        };
        let content = data.get(head..end)?;
        let kind = &data[4..8];
        data = &data[end..];
        Some((kind, content))
    })
}

fn box_head(data: &[u8]) -> Option<(u64, usize)> {
    let size = number(data.get(..4)?);
    data.get(4..8)?;
    if size == 1 {
        Some((number(data.get(8..16)?), 16))
    } else {
        Some((size, 8))
    }
}

fn inside<'a>(data: &'a [u8], path: &[&[u8; 4]]) -> Option<&'a [u8]> {
    path.iter().try_fold(data, |data, wanted| {
        boxes(data).find(|(kind, _)| kind == wanted).map(|b| b.1)
    })
}

fn mp4<S: Source>(reader: &mut Reader<S>, sound: usize) -> anyhow::Result<Index> {
    let mut position = 0;
    for _ in 0..MAX_ELEMENTS {
        let data = reader.read(position, 16)?;
        let (size, head) = box_head(data).context("no index")?;
        if &data[4..8] == b"moov" {
            let moov = whole(
                reader,
                position + head as u64,
                size.saturating_sub(head as u64),
            )?;
            let scale = inside(&moov, &[b"mvhd"]).map_or(0, |data| timescale(data).unwrap_or(0));
            let tracks = || {
                let tracks = boxes(&moov).filter(|b| b.0 == b"trak");
                tracks.map(|(_, track)| track)
            };
            let sound = tracks()
                .filter(|track| kind(track) == Some(b"soun"))
                .nth(sound)
                .and_then(|track| mp4_sound(track, scale));
            let subtitles = finish(tracks().filter_map(|track| mp4_track(track, scale)));
            let pictures = tracks()
                .find(|track| kind(track) == Some(b"vide"))
                .and_then(|track| mp4_pictures(track, scale));
            let sound = sound.map(Map::Samples);
            return Ok((subtitles, sound, pictures.unwrap_or_default()));
        }
        if size < head as u64 {
            bail!("no index");
        }
        position = position.saturating_add(size);
    }
    bail!("no index")
}

fn timescale(data: &[u8]) -> Option<u64> {
    let at = if *data.first()? == 1 { 20 } else { 12 };
    Some(number(data.get(at..at + 4)?))
}

/// What a track is for.
fn kind(track: &[u8]) -> Option<&[u8]> {
    inside(track, &[b"mdia", b"hdlr"])?.get(8..12)
}

fn words(data: &[u8]) -> Vec<u32> {
    let words = data.as_chunks::<4>().0.iter();
    words.map(|word| u32::from_be_bytes(*word)).collect()
}

/// How much later than its own clock a track is shown, in seconds.
fn mp4_delay(track: &[u8], movie_scale: u64, scale: f64) -> Option<f64> {
    let mut delay = 0.0;
    if let Some(edits) = inside(track, &[b"edts", b"elst"]) {
        let wide = *edits.first()? == 1;
        let entry = if wide { 20 } else { 12 };
        for edit in edits.get(8..)?.chunks_exact(entry) {
            let half = if wide { 8 } else { 4 };
            let (length, from) = (number(&edit[..half]), &edit[half..2 * half]);
            if from.iter().all(|byte| *byte == 0xFF) {
                delay += length as f64 / (movie_scale.max(1)) as f64;
            } else {
                delay -= number(from) as f64 / scale;
                break;
            }
        }
    }
    Some(delay)
}

/// Where every piece of the sound is, and how to read it.
fn mp4_sound(track: &[u8], movie_scale: u64) -> Option<Samples> {
    let table = inside(track, &[b"mdia", b"minf", b"stbl"])?;
    let entry = direct::codec(inside(table, &[b"stsd"])?.get(8..)?).ok()?;
    let samples = mp4_samples(track, movie_scale)?;
    Some(Samples { entry, ..samples })
}

/// When the pictures come that need no other one, and where they are.
fn mp4_pictures(track: &[u8], movie_scale: u64) -> Option<Vec<(f64, u64)>> {
    let table = inside(track, &[b"mdia", b"minf", b"stbl"])?;
    let numbers = words(inside(table, &[b"stss"])?.get(8..)?);
    let mut numbers = numbers.into_iter().peekable();
    let samples = mp4_samples(track, movie_scale)?;
    let pictures = samples.places().zip(1..);
    let pictures = pictures.filter(|(_, number)| numbers.next_if_eq(number).is_some());
    Some(pictures.map(|(place, _)| place).collect())
}

/// Where every piece of a track is.
fn mp4_samples(track: &[u8], movie_scale: u64) -> Option<Samples> {
    let media = inside(track, &[b"mdia"])?;
    let scale = timescale(inside(media, &[b"mdhd"])?).filter(|scale| *scale > 0)? as f64;
    let table = inside(media, &[b"minf", b"stbl"])?;
    let list = |name: &[u8; 4], from: usize| Some(words(inside(table, &[name])?.get(from..)?));
    let sizes = list(b"stsz", 4)?;
    let chunks = match list(b"stco", 8) {
        Some(chunks) => chunks.into_iter().map(u64::from).collect(),
        None => {
            let places = inside(table, &[b"co64"])?.get(8..)?.as_chunks::<8>().0;
            places
                .iter()
                .map(|place| u64::from_be_bytes(*place))
                .collect()
        }
    };
    let samples = Samples {
        entry: Vec::new(),
        ticks_per_second: scale,
        delay: mp4_delay(track, movie_scale, scale)?,
        lengths: list(b"stts", 8)?
            .as_chunks()
            .0
            .iter()
            .map(|[a, b]| (*a, *b))
            .collect(),
        sizes: match sizes.first()? {
            0 => Sizes::Each(sizes.get(2..)?.to_vec()),
            size => Sizes::Same(*size),
        },
        runs: list(b"stsc", 8)?
            .as_chunks()
            .0
            .iter()
            .map(|[a, b, _]| (*a, *b))
            .collect(),
        chunks,
    };
    // A film that comes in pieces has nothing in these lists.
    (!samples.chunks.is_empty()).then_some(samples)
}

/// A film has a few thousand. A broken file can claim billions, and they would fill the memory.
const MAX_CUES: usize = 100_000;

fn mp4_track(track: &[u8], movie_scale: u64) -> Option<Track> {
    let media = inside(track, &[b"mdia"])?;
    if ![&b"sbtl"[..], b"subt", b"text"].contains(&kind(track)?) {
        return None;
    }
    let header = inside(media, &[b"mdhd"])?;
    let scale = timescale(header).filter(|scale| *scale > 0)? as f64;
    let at = if header[0] == 1 { 32 } else { 20 };
    let packed = number(header.get(at..at + 2)?);
    let language = [10, 5, 0]
        .iter()
        .map(|shift| char::from((packed >> shift & 31) as u8 + 0x60))
        .collect();
    let table = inside(media, &[b"minf", b"stbl"])?;
    let sizes = words(inside(table, &[b"stsz"])?.get(4..)?);
    let times = words(inside(table, &[b"stts"])?.get(8..)?);
    let delay = mp4_delay(track, movie_scale, scale)?;

    let mut cues = Vec::new();
    let (mut time, mut index) = (0u64, 0usize);
    for [count, length] in times.as_chunks().0 {
        for _ in 0..*count {
            if index == MAX_CUES {
                return None;
            }
            let size = match sizes.first()? {
                0 => *sizes.get(2 + index)?,
                size => *size,
            };
            let end = time + u64::from(*length);
            // Only the length of the text, which is zero, means that nothing is shown.
            if size > 2 {
                cues.push(Cue::new(
                    time as f64 / scale + delay,
                    end as f64 / scale + delay,
                ));
            }
            time = end;
            index += 1;
        }
    }
    Some(Track {
        language,
        text: true,
        cues,
    })
}

/// Sorts the places by their time, and leaves out those that would go back in the file. A line of text can stand in
/// the part before the one that its time belongs to, and what is read goes forward only.
fn in_order(places: &mut Vec<(f64, u64)>) {
    places.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut last = None;
    places.retain(|place| {
        let goes_on = last.is_none_or(|before| place.1 > before);
        if goes_on {
            last = Some(place.1);
        }
        goes_on
    });
}

#[cfg(test)]
mod tests {
    use super::{
        super::{
            direct::{element, value},
            source::Bytes,
        },
        *,
    };

    /// A server that says that its film is bigger than any drive.
    struct Endless(Vec<u8>);

    impl Source for Endless {
        fn size(&self) -> u64 {
            1 << 60
        }
        fn fetch(&mut self, offset: u64, size: u64) -> anyhow::Result<Vec<u8>> {
            assert!(size <= MAX_INDEX, "it asked for {} bytes", size);
            let bytes = self.0.iter().copied().chain(std::iter::repeat(0));
            Ok(bytes.skip(offset as usize).take(size as usize).collect())
        }
        fn stream(&self, _: u64, _: u64) -> anyhow::Result<Box<dyn std::io::Read + Send>> {
            unreachable!()
        }
    }

    #[test]
    fn a_file_that_claims_a_huge_index_does_not_fill_the_memory() {
        for id in [SEEK_HEAD, INFO, TRACKS, CUES] {
            let mut file = element(0x1A45_DFA3, &[]);
            for id in [SEGMENT, id] {
                file.extend(id.to_be_bytes());
                file.extend((1u64 << 56 | 1 << 50).to_be_bytes());
            }
            assert!(super::read(Reader::new(Endless(file), Vec::new()), 0).is_err());
        }
        let mut film = b"\0\0\0\x08ftyp\0\0\0\x01moov".to_vec();
        film.extend((1u64 << 50).to_be_bytes());
        assert!(super::read(Reader::new(Endless(film), Vec::new()), 0).is_err());
    }

    fn read(file: Bytes) -> anyhow::Result<Vec<Track>> {
        Ok(super::read(Reader::new(file, Vec::new()), 0)?.subtitles)
    }

    fn track(number: u64, kind: u64, codec: &[u8], language: &[u8]) -> Vec<u8> {
        let parts = [
            value(TRACK_NUMBER, number),
            value(TRACK_TYPE, kind),
            element(CODEC_ID, codec),
            element(LANGUAGE, language),
        ];
        element(TRACK_ENTRY, &parts.concat())
    }

    fn cue(time: u64, track: u64, duration: Option<u64>) -> Vec<u8> {
        let mut position = value(CUE_TRACK, track);
        if let Some(duration) = duration {
            position.extend(value(CUE_DURATION, duration));
        }
        let parts = [
            value(CUE_TIME, time),
            element(CUE_TRACK_POSITIONS, &position),
        ];
        element(CUE_POINT, &parts.concat())
    }

    #[test]
    fn leaves_out_a_place_that_goes_back_in_the_file() {
        // The line at 22.3 stands in the part that begins at 20, and the part of 22 comes after that one.
        let mut places = vec![
            (22.3, 100),
            (24.5, 300),
            (20.0, 100),
            (24.0, 300),
            (22.0, 200),
        ];
        in_order(&mut places);
        assert_eq!(places, [(20.0, 100), (22.0, 200), (24.0, 300)]);
    }

    #[test]
    fn reads_the_index_at_the_end_of_a_matroska_file() {
        let info = element(INFO, &value(TIMESTAMP_SCALE, 1_000_000));
        let tracks = [
            track(1, 1, b"V_MPEG4/ISO/AVC", b"und"),
            track(2, 0x11, b"S_TEXT/UTF8", b"ara"),
            track(3, 0x11, b"S_HDMV/PGS", b"eng"),
        ];
        let tracks = element(TRACKS, &tracks.concat());
        let mut cluster = value(CLUSTER_TIMESTAMP, 500);
        cluster.extend(vec![0; 600_000]);
        let cluster = element(CLUSTER, &cluster);
        let seek = |at: usize| {
            let parts = [
                element(SEEK_ID, &CUES.to_be_bytes()),
                value(SEEK_POSITION, at as u64),
            ];
            element(SEEK_HEAD, &element(SEEK, &parts.concat()))
        };
        let before = seek(0).len() + info.len() + tracks.len() + cluster.len();
        let cues = [
            cue(500, 1, None),
            cue(4500, 2, Some(1500)),
            cue(2500, 2, Some(1000)),
            cue(3000, 3, None),
        ];
        let segment = [
            seek(before),
            info,
            tracks,
            cluster,
            element(CUES, &cues.concat()),
        ];
        let file = [
            element(0x1A45_DFA3, b"head"),
            element(SEGMENT, &segment.concat()),
        ]
        .concat();
        let tracks = read(Bytes(file)).unwrap();
        assert_eq!(tracks.len(), 2);
        assert_eq!((tracks[0].language.as_str(), tracks[0].text), ("ara", true));
        assert_eq!(tracks[0].cues, [Cue::new(2.0, 3.0), Cue::new(4.0, 5.5)]);
        assert_eq!(
            (tracks[1].language.as_str(), tracks[1].text),
            ("eng", false)
        );
        assert_eq!(tracks[1].cues, [Cue::new(2.5, 2.5)]);
    }

    #[test]
    fn finds_where_the_player_begins() {
        let tracks = [
            track(1, 1, b"V_MPEG4/ISO/AVC", b"und"),
            track(2, 0x11, b"S_TEXT/UTF8", b"ara"),
        ];
        let at = |time: u64, track: u64, place: u64| {
            let position = [value(CUE_TRACK, track), value(CUE_CLUSTER_POSITION, place)];
            let parts = [
                value(CUE_TIME, time),
                element(CUE_TRACK_POSITIONS, &position.concat()),
            ];
            element(CUE_POINT, &parts.concat())
        };
        // The clock of this film begins at half a second.
        let cues = [at(500, 1, 100), at(4500, 2, 200), at(10_500, 1, 300)];
        let segment = [
            element(TRACKS, &tracks.concat()),
            element(CUES, &cues.concat()),
            element(CLUSTER, &value(CLUSTER_TIMESTAMP, 500)),
        ];
        let head = element(0x1A45_DFA3, b"head");
        let segment = element(SEGMENT, &segment.concat());
        let file = [&head[..], &segment].concat();
        let start = (file.len() - segment.len() + 12) as u64;
        let place = |time| place_of(Reader::new(Bytes(file.clone()), Vec::new()), time);
        // A subtitle that comes between two pictures is no place to begin.
        for (time, wanted) in [(0.0, 100), (9.9, 100), (10.0, 300), (9999.0, 300)] {
            assert_eq!(place(time).unwrap(), start + wanted, "{time}");
        }
        assert!(place(-1.0).is_err());
        assert!(place(f64::NAN).is_err());
    }

    fn mp4_box(name: &[u8], parts: &[Vec<u8>]) -> Vec<u8> {
        let content = parts.concat();
        let size = (8 + content.len() as u32).to_be_bytes();
        [&size[..], name, &content].concat()
    }

    /// A film with one track of text, whose lines are `count` times one second long.
    fn mp4_with_text(count: u32) -> Vec<u8> {
        let words = |words: &[u32]| words.iter().flat_map(|word| word.to_be_bytes()).collect();
        let sizes = mp4_box(b"stsz", &[words(&[0, 10, count])]);
        let times = mp4_box(b"stts", &[words(&[0, 1, count, 1000])]);
        let table = mp4_box(b"minf", &[mp4_box(b"stbl", &[sizes, times])]);
        let kind = mp4_box(b"hdlr", &[words(&[0, 0]), b"text".to_vec()]);
        let header = mp4_box(b"mdhd", &[words(&[0, 0, 0, 1000, 0, 0])]);
        let track = mp4_box(b"trak", &[mp4_box(b"mdia", &[header, kind, table])]);
        let start = mp4_box(b"ftyp", &[b"isom".to_vec(), words(&[0])]);
        [start, mp4_box(b"moov", &[track])].concat()
    }

    #[test]
    fn reads_an_mp4_but_not_one_that_claims_billions_of_lines() {
        let tracks = read(Bytes(mp4_with_text(3))).unwrap();
        assert_eq!(
            tracks[0].cues,
            [Cue::new(0.0, 1.0), Cue::new(1.0, 2.0), Cue::new(2.0, 3.0)]
        );
        assert!(read(Bytes(mp4_with_text(u32::MAX))).unwrap().is_empty());
    }

    #[test]
    fn does_not_trust_what_a_broken_file_says() {
        for file in [
            b"hello, this is not a film".to_vec(),
            [
                element(0x1A45_DFA3, b"head"),
                vec![0x18, 0x53, 0x80, 0x67, 0xFF, 0x15, 0x49, 0xA9],
            ]
            .concat(),
            b"\0\0\0\x10ftypisom\0\0\0\0\0\0\0\x04moov".to_vec(),
            b"\0\0\0\x10ftypisom\0\0\0\0\xff\xff\xff\xffmoov".to_vec(),
        ] {
            assert!(read(Bytes(file)).map_or(true, |tracks| tracks.is_empty()));
        }
    }
}
