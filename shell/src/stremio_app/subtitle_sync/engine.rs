//! Hears a video as it is watched, and finds the timing of its subtitles as soon as it can.
//!
//! The times of the subtitles inside the file are the best answer. The voices check it, because some files hold
//! subtitles that are a little early or late. Until the inside is read, and when there is nothing in it, the voices tell.
//! Hearing goes on while the film plays, because the timing can change in the middle of it.

use super::{
    align::{self, Fit, Segment},
    audio::{Audio, Way},
    direct::Direct,
    ear::Ear,
    embedded::{self, Contents, Track},
    heard::Heard,
    last_step::Lead,
    scout::{Goal, Playing, Scout},
    source::{Http, Local, Reader},
    talk::{self, Match, Sound, Timing, Voices},
    Cue,
};
use crate::stremio_app::{
    ffmpeg, local_file,
    stremio_server::{self as server, engine::is_video, is_server_address},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::atomic::{AtomicBool, Ordering},
    sync::Arc,
    thread,
    time::{Duration, Instant},
};

pub const PROGRESS: &str = "subtitle-sync-progress";
pub const RESULT: &str = "subtitle-sync-result";
/// How much of the talk each subtitle has in its time, from 0 to 1, as far as that is known.
pub const FITS: &str = "subtitle-sync-fits";

/// How far away from zero the timing is looked for, in seconds. Some versions of a film start minutes later.
pub const RANGE: f64 = 400.0;
/// After so many lines that could be compared, a subtitle that nothing speaks for is one of another film. Of a hundred that
/// belong to it, two have no answer by then, and most of those get it later. When something does speak for it, it gets
/// longer. The lines inside the file tell two films apart almost for sure, so with them a few are enough.
const ASKED: f64 = 25.0;
const ASKED_WHEN_LIKELY: f64 = 40.0;
const ASKED_OF_STRANGER: f64 = 8.0;
const ASKED_OF_ANOTHER_VIDEO: f64 = 15.0;
/// A few lines of another film fit some place by luck. Such a timing has to stay clear while so much more is heard, in
/// seconds. Of a hundred subtitles for other films four had an answer without this.
const STEADY_AFTER: f64 = 10.0;
/// It is another timing when it moves what is on screen by more than this, in seconds.
const SAME_TIMING: f64 = 0.5;
/// After so much sound the viewer hears how it stands, whatever it was: in some films hardly anybody talks. Nine of ten
/// answers come in the first two minutes. The search goes on after it.
const LONG_ENOUGH: f64 = 300.0;
/// And after so much of the film, in seconds, also when nothing of it could be heard. Near the end it is half of the rest.
const LONG_SEARCH: f64 = 240.0;
/// The page hears that the search goes on after so much more sound, in seconds.
const NEW_SOUND: f64 = 5.0;
/// Most answers come after about so much sound.
const USUAL: f64 = 90.0;
/// So far it is when a subtitle that nothing speaks for is known, and so far when every other one is. The rest is the
/// answer.
const FIRST_PROGRESS: f64 = 0.75;
const MOST_PROGRESS: f64 = 0.95;
/// Nothing new was heard for so long, so the search waits for the sound of the film.
const NO_SOUND: Duration = Duration::from_secs(6);
/// So much was heard and nobody talked, in seconds, so it waits for somebody who does.
const NO_TALK: f64 = 10.0;
const LEAST_TALK: f64 = 1.0;
/// The film went on for so long, in seconds, and nothing new of it could be heard. Then the viewer is told.
const DEAF_AFTER: f64 = 45.0;
const MOST_TROUBLES: usize = 8;
/// Another subtitle has to be surer than that before this one follows it. In the first minutes one of them is wrong now
/// and then, so two have to agree there, or one has to be almost certain. Two with the same times are copies, and make
/// the same mistake together.
const LIKELY_HELPER: f64 = 0.9;
const CERTAIN_HELPER: f64 = 0.995;
/// So many other subtitles have to agree with each other, and not with this one, until it is said to be for another
/// video.
const ENOUGH_OTHERS: usize = 2;
/// When so many others have none of the talk in their time, and none has it, the video itself is another one. Then a few
/// lines that fit were luck.
const ENOUGH_STRANGERS: usize = 3;
/// How much more likely everything that was heard has to be with another subtitle, as a natural logarithm, until it
/// takes the place of the first one: when no timing is on screen yet, and later, when somebody reads it already.
const LEAD_FIRST: f64 = 5.0;
const LEAD_LATER: f64 = 10.0;
/// After so much sound the viewer keeps the subtitle, in seconds.
const CHOICE_ENDS: f64 = 240.0;
/// A new answer has to move some line by more than this, in seconds. Nobody sees one step of that size, but without
/// them the lines stay a visible bit away from their time.
const SMALLEST_STEP: f64 = 0.04;
/// A viewer notices a line that moves by more than this, in seconds, when it is so near. Everything else waits until
/// the last answer was told so long ago.
const NOTICED: f64 = 0.1;
const NEAR: f64 = 60.0;
const TOLD_JUST_NOW: Duration = Duration::from_secs(15);
/// Two answers that are closer than this say the same, in seconds.
const STEADY: f64 = 0.12;
/// An answer that moved by less than this after the last small step is still the same one, in seconds.
const SAME_BASE: f64 = 0.2;
/// Its parts moved together when most of them are this close to each other. No step is smaller, so a larger difference can
/// be the step itself.
const UNEVEN: f64 = 0.06;
/// An answer of the voices that is closer than this to the one from the inside of the file means the same, in seconds.
const SAME_ANSWER: f64 = 1.0;
/// One line out of so many has the same time in a saved timing as inside the file, when that one was made of it.
const PART_THAT_IS_SAME: usize = 5;
/// Two timings that know the same cut can have it so far from each other, in seconds.
const SAME_BORDER: f64 = 60.0;
/// The first answer is told at once when a line comes within so many seconds, or when it is almost certain. Otherwise
/// nobody misses it yet, so it waits until more sound says the same, but not longer than this. One that is less than
/// likely waits longer, and the same again does not help it: three lines that fit by luck fit the next time too.
const SOON: f64 = 2.0;
const CERTAIN: f64 = 0.98;
const LIKELY: f64 = 0.9;
const HOLD_BACK: Duration = Duration::from_secs(3);
const HOLD_BACK_DOUBTFUL: Duration = Duration::from_secs(6);

/// So much is heard of what the player holds before a subtitle is chosen, in seconds. It is enough for the first answer,
/// and the rest comes slowly: maybe nobody ever wants one.
const HEARD_BEFORE: f64 = 120.0;
/// How much sound is worth hearing at first, how much more until the first answer, and after it. A step in the timing is
/// followed as soon as a few lines after it were heard.
const LEAST_FIRST: f64 = 8.0;
const LEAST_NEXT: f64 = 4.0;
const LEAST_LATER: f64 = 10.0;
const PAUSE_FIRST: Duration = Duration::from_millis(200);
/// The inside of a video that could not be read is tried again after so long. Its server may have been busy with the
/// start of the video, and who only looks has to wait then.
const LOOK_AGAIN: [Duration; 6] = [
    Duration::from_secs(3),
    Duration::from_secs(8),
    Duration::from_secs(15),
    Duration::from_secs(60),
    Duration::from_secs(180),
    Duration::from_secs(600),
];
/// Something that went wrong is tried again after so long, and the last one counts from then on. Nothing ends the search
/// while the film plays.
const TRY_AGAIN: [Duration; 4] = [
    Duration::from_secs(1),
    Duration::from_secs(3),
    Duration::from_secs(10),
    Duration::from_secs(30),
];
/// After so many of them the viewer is told, when there is no answer yet.
const TOLD_AFTER: usize = 4;
/// When all places that were planned are heard and the film went on by so much, in seconds, there are new ones: for who
/// waits, and for who only follows the film.
const PLAN_AGAIN: f64 = 120.0;
const FOLLOW_AGAIN: f64 = 240.0;
/// Who asks for a timing again does not wait for that, but one look a moment ago is enough.
const LOOKED_JUST_NOW: Duration = Duration::from_secs(3);
const PAUSE_LATER: Duration = Duration::from_secs(1);
/// The engine forgets a film that nobody asks for within a minute, although the player may still have all of it.
const PAUSE_SLOW: Duration = Duration::from_secs(10);
/// Who goes on somewhere else in the video waits for the timing there, but not longer than this.
const HURRY: Duration = Duration::from_secs(60);
/// So much has to be heard there, in seconds. Less does not show yet that the timing is another one in this part.
const HEARD_THERE: f64 = 45.0;
/// The time goes on by less than this between two looks, in seconds, even when the video plays twice as fast.
const JUMP: f64 = 10.0;
/// How much is heard before it is saved.
const SAVE_EVERY: f64 = 300.0;
/// The chance that the inside of the file is wrong before anything is heard, and when the viewer did not accept it.
const DOUBT: f64 = 0.02;
const DOUBT_REFUSED: f64 = 0.7;
/// After so much sound nothing more is downloaded only to check the inside of the file, in seconds. What the player holds
/// is still heard.
const INSIDE_CHECKED: f64 = 900.0;
/// How far away its lines are looked for in one part of the film, in seconds.
const CHECK_RANGE: f64 = 30.0;
/// The player gets this long to open the video.
const OPEN_TIMEOUT: Duration = Duration::from_secs(120);
/// Some streams never say how big they are, so nobody waits longer for it.
const SIZE_COMES: Duration = Duration::from_secs(10);
/// When so much of a short video was heard, the rest does not tell more.
const ALMOST_ALL: f64 = 0.9;
/// No film goes on for so long, in seconds. A line after that is a broken one.
const LONGEST: f64 = 1e6;
/// A subtitle with less than this of the talk has only a part of the film.
const WHOLE: f64 = 0.8;
/// Embedded subtitles with fewer lines are only for signs.
const FEWEST_CUES: usize = 12;
/// One with fewer lines than this part of another subtitle says nothing about it. A few lines at the start of a film can
/// be the same in every episode.
const FEWEST_OF_IT: usize = 4;
const MOST_EMBEDDED: usize = 4;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub id: u64,
    pub url: String,
    #[serde(default)]
    pub file: Option<String>,
    #[serde(default)]
    pub audio_track: usize,
    /// Where the viewer is, in seconds.
    #[serde(default)]
    pub time: f64,
    #[serde(default)]
    pub duration: f64,
    /// The viewer did not accept the last answer.
    #[serde(default)]
    pub refused: bool,
    /// An answer of an earlier request is on screen already.
    #[serde(default)]
    pub answered: bool,
    /// That answer.
    #[serde(default)]
    pub shown: Vec<Segment>,
    /// The same search goes on with more subtitles, and nobody asked for it again.
    #[serde(default)]
    pub helped: bool,
    /// The first one matters. The others help when it is not clear. Without any, only the inside of the file is read.
    #[serde(default)]
    pub tracks: Vec<Subtitle>,
}

#[cfg(test)]
impl Request {
    /// Only the subtitles matter to the tests.
    pub fn of(tracks: Vec<Subtitle>) -> Self {
        Self {
            id: 1,
            url: "http://a/b".to_owned(),
            file: None,
            audio_track: 0,
            time: 0.0,
            duration: 0.0,
            refused: false,
            answered: false,
            shown: Vec::new(),
            helped: false,
            tracks,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Subtitle {
    pub id: String,
    #[serde(deserialize_with = "cues")]
    pub cues: Vec<Cue>,
    /// The viewer did not choose the first one, so this one can take its place.
    #[serde(default)]
    pub can_replace: bool,
}

/// The start, the end and the letters of every line.
fn cues<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Vec<Cue>, D::Error> {
    let is_time = |time: &f64| (0.0..LONGEST).contains(time);
    let mut cues: Vec<Cue> = Vec::<(f64, f64, u32)>::deserialize(input)?
        .into_iter()
        .filter(|(start, end, _)| is_time(start) && is_time(end) && end >= start)
        .map(|(start, end, length)| Cue { start, end, length })
        .collect();
    cues.sort_by(|a, b| a.start.total_cmp(&b.start));
    Ok(cues)
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub(super) struct Answer {
    pub(super) id: String,
    pub(super) segments: Vec<Segment>,
}

impl Answer {
    /// The same answer with every line so much later.
    fn later(&self, later: f64) -> Self {
        let segments = self.segments.iter().enumerate();
        Self {
            id: self.id.clone(),
            segments: segments
                .map(|(index, segment)| Segment {
                    from: if index == 0 {
                        0.0
                    } else {
                        segment.from + later
                    },
                    offset: segment.offset + later,
                    ..*segment
                })
                .collect(),
        }
    }

    /// The same answer with lines that are so much later from some times of the video on.
    fn with_steps(&self, steps: &[(f64, f64)]) -> Self {
        let mut segments: Vec<Segment> = Vec::new();
        let mut borders: Vec<f64> = self.segments.iter().map(|one| one.from).collect();
        borders.extend(steps.iter().map(|step| step.0));
        borders.sort_by(f64::total_cmp);
        borders.dedup();
        for from in borders {
            let next = self.segments.partition_point(|one| one.from <= from);
            let next_step = steps.partition_point(|step| step.0 <= from);
            let later = steps[..next_step].last().map_or(0.0, |step| step.1);
            segments.extend(self.segments.get(next.max(1) - 1).map(|one| Segment {
                from,
                offset: one.offset + later,
                ..*one
            }));
        }
        let id = self.id.clone();
        Self { id, segments }
    }

    /// The time in the subtitle that belongs to a time of the video.
    fn line_at(&self, time: f64) -> f64 {
        let segment = self.part_at(time);
        segment.map_or(time, |one| (time - one.offset) / one.rate)
    }

    fn part_at(&self, time: f64) -> Option<&Segment> {
        let next = self.segments.partition_point(|one| one.from <= time);
        self.segments.get(next.max(1) - 1)
    }
}

/// Where the lines come later or earlier from one part of a timing to the next, and by how much. Another speed is no jump.
fn jumps(segments: &[Segment]) -> Vec<(f64, f64)> {
    let both = segments.windows(2);
    both.filter(|two| (two[0].rate - two[1].rate).abs() < 1e-6)
        .map(|two| (two[1].from, two[1].offset - two[0].offset))
        .collect()
}

/// Looks inside a video in the background, and does it again when that was of no use.
struct Look {
    url: String,
    audio_track: usize,
    contents: flume::Receiver<anyhow::Result<Contents>>,
    begun: Instant,
    /// How often it was of no use, and when the next one begins.
    failed: usize,
    next: Option<Instant>,
}

impl Look {
    fn new(url: &str, audio_track: usize) -> Self {
        let mut look = Self {
            url: url.to_owned(),
            audio_track,
            contents: flume::unbounded().1,
            begun: Instant::now(),
            failed: 0,
            next: None,
        };
        look.begin();
        look
    }

    fn begin(&mut self) {
        let (sender, contents) = flume::unbounded();
        let (url, audio_track) = (self.url.clone(), self.audio_track);
        thread::spawn(move || sender.send(read_inside(&url, audio_track)).ok());
        (self.contents, self.begun, self.next) = (contents, Instant::now(), None);
    }

    /// What it found, once.
    fn step(&mut self) -> Option<anyhow::Result<Contents>> {
        if self.next.is_some_and(|next| next <= Instant::now()) {
            self.begin();
        }
        self.contents.try_recv().ok()
    }

    /// What it found was of no use.
    fn fail(&mut self) {
        let wait = LOOK_AGAIN[self.failed.min(LOOK_AGAIN.len() - 1)];
        self.next = Some(Instant::now() + wait);
        self.failed += 1;
    }

    /// The viewer waits for it.
    fn hurry(&mut self) {
        let is_over = self.contents.is_disconnected() && self.contents.is_empty();
        if is_over && self.begun.elapsed() >= LOOKED_JUST_NOW {
            self.begin();
        }
    }
}

/// The video that plays, with everything that is known about it.
struct Video {
    url: String,
    file: Option<String>,
    audio_track: usize,
    ear: Ear,
    sound: Sound,
    /// How much was heard since the last time it was saved.
    unsaved: f64,
    look: Look,
    /// How big the file is whose inside is known, in bytes.
    size: u64,
    /// What the last look found, until somebody knows that it was at the right file.
    found: Option<Contents>,
    /// The file whose inside is known has the size of the one that plays. Nothing else is kept for another day.
    is_checked: bool,
    /// Since when the player shows this video.
    plays: Option<Instant>,
    embedded: Option<Vec<Track>>,
    /// Reads the sound of any part at once, when the index of the file is known.
    direct: Option<Arc<Direct>>,
    /// Hears where people talk the most, as long as the viewer waits.
    scout: Scout,
}

impl Video {
    fn open(request: &Request, mpv: Option<Arc<libmpv2::Mpv>>) -> Self {
        thread::spawn(ffmpeg::wake);
        Self {
            url: request.url.clone(),
            file: None,
            audio_track: request.audio_track,
            ear: Ear::new(mpv, &request.url, request.audio_track),
            sound: Sound::default(),
            unsaved: 0.0,
            look: Look::new(&request.url, request.audio_track),
            size: 0,
            is_checked: false,
            found: None,
            plays: None,
            embedded: None,
            direct: None,
            scout: Scout::new(),
        }
    }

    fn is_of(&self, request: &Request) -> bool {
        self.url == request.url && self.audio_track == request.audio_track
    }

    /// Takes what is known about the inside of the file, and tells whether something new is. `size` is how big the
    /// player says that the file is. It says that soon, and until then nobody knows whether the look was at the same one.
    fn know(&mut self, size: Option<f64>, can_wait: bool) -> bool {
        match self.look.step() {
            Some(Ok(contents)) => self.found = Some(contents),
            Some(Err(error)) => {
                eprintln!("No subtitle times inside the video: {error:#}");
                self.forget();
            }
            None => {}
        }
        if can_wait && size.is_none() {
            return false;
        }
        let mut is_new = false;
        if let Some(contents) = self.found.take() {
            is_new = !contents.subtitles.is_empty();
            self.size = contents.size;
            self.embedded = Some(contents.subtitles);
            self.direct = contents.sound.map(Arc::new);
        }
        // A server that is busy can send a short film that says so. Its times and places are not those of this one.
        if self.size > 0 && size.is_some_and(|size| size != self.size as f64) {
            eprintln!("The server gave another file than the one that plays");
            self.forget();
            // What was heard with its places is the sound of nobody knows what.
            self.unsaved = 0.0;
            self.sound = Sound::default();
            self.ear.start_again();
            self.remember();
            return false;
        }
        self.is_checked = self.size > 0 && size.is_some();
        is_new
    }

    /// The last look was of no use. Nobody waits longer for it than for the first one, but what comes later still tells
    /// where the sound is.
    fn forget(&mut self) {
        (self.size, self.embedded, self.direct) = (0, Some(Vec::new()), None);
        self.look.fail();
    }

    /// The viewer asks once more, so what did not work is tried again at once.
    fn try_again(&mut self) {
        if self.size == 0 {
            self.look.hurry();
        }
        self.scout.forgive();
    }

    /// The name of the file can be known later than its address. What was heard of it another time is known then.
    fn rename(&mut self, file: &Option<String>) {
        if file.is_none() || self.file == *file {
            return;
        }
        self.file.clone_from(file);
        self.remember();
    }

    /// Takes in what was heard of this file another time.
    fn remember(&mut self) {
        if let (Some(file), Some(memory)) = (&self.file, Heard::new()) {
            let parts = memory.load(file, self.audio_track);
            parts.iter().for_each(|part| self.sound.add(part));
        }
    }

    fn save(&mut self) {
        if self.unsaved > 0.0 && self.is_checked {
            self.unsaved = 0.0;
            if let (Some(file), Some(memory)) = (&self.file, Heard::new()) {
                memory.save(file, self.audio_track, &self.sound.parts());
            }
        }
    }
}

impl Drop for Video {
    fn drop(&mut self) {
        self.save();
    }
}

/// The times of the subtitles inside the file, and where its sound is.
fn read_inside(url: &str, audio_track: usize) -> anyhow::Result<Contents> {
    let mut contents = match local_file::path(url) {
        Some(path) => Local::open(&path)
            .and_then(|file| embedded::read(Reader::new(file, Vec::new()), audio_track)),
        None => Http::open(url)
            .and_then(|(file, start)| embedded::read(Reader::new(file, start), audio_track)),
    }?;
    let tracks = &mut contents.subtitles;
    // Signs alone say nothing about the talks.
    let most = tracks.iter().map(|track| track.cues.len()).max();
    let fewest = (most.unwrap_or(0) * 2 / 5).max(FEWEST_CUES);
    tracks.retain(|track| track.cues.len() >= fewest);
    tracks.sort_by_key(|track| (!track.text, std::cmp::Reverse(track.cues.len())));
    tracks.truncate(MOST_EMBEDDED);
    Ok(contents)
}

/// A subtitle, and its timing after what was heard until now.
struct Candidate {
    track: Subtitle,
    matching: Match,
    timing: Option<Timing>,
    /// How many of its lines could be compared until now.
    asked: f64,
    /// How much was heard when the timing became clear, and that timing, while it can still be luck. And whether it stayed
    /// the same since.
    clear_since: Option<(f64, Vec<Segment>)>,
    is_steady: bool,
    /// The last timing that was good enough to be shown, and the one that another time left.
    kept: Option<Vec<Segment>>,
    saved: Vec<Segment>,
}

impl Candidate {
    /// Who did not accept the last answer waits for the voices, and it can have come from the lines inside the file.
    fn new(track: Subtitle, is_refused: bool) -> Self {
        let matching = Match::new(&track.cues, RANGE);
        Self {
            matching: if is_refused {
                matching.by_voices()
            } else {
                matching
            },
            track,
            timing: None,
            asked: 0.0,
            clear_since: None,
            is_steady: false,
            kept: None,
            saved: Vec::new(),
        }
    }

    fn hear(&mut self, sound: &Sound, viewer: f64) {
        self.timing = self.matching.fit(sound);
        self.asked = sound.asked(&self.track.cues);
        let seconds = sound.seconds();
        let timing = self.timing.as_ref();
        let clear = timing.filter(|timing| timing.is_clear(viewer));
        let before = self.clear_since.take();
        self.clear_since = clear.map(|timing| {
            let is_same = |since: &(f64, Vec<Segment>)| {
                moved_at(&since.1, &timing.segments, viewer) <= SAME_TIMING
            };
            let before = before.filter(is_same);
            before.unwrap_or_else(|| (seconds, timing.segments.clone()))
        });
        let is_old = |since: &(f64, Vec<Segment>)| seconds - since.0 >= STEADY_AFTER;
        self.is_steady = self.clear_since.as_ref().is_some_and(is_old);
    }

    /// The chance that its timing is right where the viewer is.
    fn chance(&self, viewer: f64) -> f64 {
        let timing = self.timing.as_ref();
        timing.map_or(0.0, |timing| timing.chance(viewer))
    }

    fn clear(&self, viewer: f64) -> Option<&Timing> {
        self.timing
            .as_ref()
            .filter(|timing| self.is_steady || timing.belongs.is_sure())
            .filter(|timing| timing.is_clear(viewer))
    }

    /// What to show of a clear timing. The one that is shown stays in every part where the other is not clearly better.
    fn settled(&mut self, viewer: f64) -> Option<Vec<Segment>> {
        let new = self.clear(viewer)?.segments.clone();
        let kept = self.kept.as_ref().map(|kept| (&kept[..], &self.saved[..]));
        self.kept = Some(match kept {
            Some(kept) => self.matching.settled(kept, &new, viewer),
            None => new,
        });
        self.kept.clone()
    }

    fn fits(&self) -> f64 {
        self.timing.as_ref().map_or(f64::MIN, |timing| timing.fits)
    }

    /// Whether something that was heard speaks for it.
    fn is_likely(&self) -> bool {
        let timing = self.timing.as_ref();
        timing.is_some_and(|timing| timing.belongs.is_likely())
    }
}

/// What holds a search up.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Wait {
    /// The sound of the film is not there yet.
    Sound,
    /// Nobody talks here, or the subtitle has no line for it.
    Talk,
}

impl Wait {
    fn name(self) -> &'static str {
        match self {
            Self::Sound => "sound",
            Self::Talk => "talk",
        }
    }
}

/// An answer that was not told yet.
struct Early {
    answer: Answer,
    /// Since when it is the same one.
    since: Instant,
    chance: f64,
}

impl Early {
    /// The one after `before`. When it says the same where the viewer is, it does not wait from the start again.
    fn after(before: Option<Self>, answer: Answer, chance: f64, viewer: f64) -> (Self, bool) {
        let before = before.filter(|early| {
            let moved = early.answer.line_at(viewer) - answer.line_at(viewer);
            early.answer.id == answer.id && moved.abs() <= STEADY
        });
        let is_same = before.is_some();
        let since = before.map_or_else(Instant::now, |early| early.since);
        let early = Self {
            answer,
            since,
            chance,
        };
        (early, is_same)
    }

    fn waited(&self) -> bool {
        let long_enough = if self.chance >= LIKELY {
            HOLD_BACK
        } else {
            HOLD_BACK_DOUBTFUL
        };
        self.chance >= CERTAIN || self.since.elapsed() > long_enough
    }
}

/// One subtitle that the viewer wants to have in time.
pub(super) struct Job {
    request: Request,
    cancelled: Arc<AtomicBool>,
    /// The first one is on screen, or will be.
    candidates: Vec<Candidate>,
    /// What another search found out about the first one. It can have heard more of the film.
    earlier: Option<Answer>,
    /// What is on screen now, and when that was told.
    answer: Option<Answer>,
    told: Option<Instant>,
    /// A newer answer that nobody sees yet.
    waits: Option<Answer>,
    /// The first answer, as long as it waits for more sound that says the same.
    early: Option<Early>,
    /// The answer of a subtitle that fits better than the first one. A few lines can fit by luck, and the first one does
    /// not come back, so this one has to stay the better one for a while.
    rival: Option<Early>,
    /// The other subtitles that fit, when this one does not.
    others: Vec<Answer>,
    /// How much of the talk each subtitle has in its time, and what of that was told.
    fits: BTreeMap<String, f64>,
    told_fits: BTreeMap<String, f64>,
    told_no_match: bool,
    /// Whether the viewer was told about others that fit instead. They can come after it was said that this one does not.
    told_others: bool,
    /// The viewer heard that it is for another film, and not only that nobody can say.
    told_strange: bool,
    /// Nearly all of the film was heard, so nothing more comes that could change a timing.
    is_over: bool,
    /// The viewer knows that nothing can be heard, until something is.
    told_deaf: bool,
    /// Where the viewer was the last time.
    viewer: f64,
    /// When the viewer went to a part that nobody heard yet.
    jumped: Option<Instant>,
    /// Nothing that is heard later can change the answer.
    is_done: bool,
    /// The subtitles were compared with the ones inside the file, which do not know these.
    knows_inside: bool,
    strangers: BTreeSet<String>,
    /// What the inside of the file says about the first subtitle. The voices only correct it.
    pub(super) inside: Option<Answer>,
    /// The voices against the lines that the inside of the file brought into time.
    check: Option<(Answer, Match)>,
    /// The last small step, and the answer that it belongs to.
    step: Option<(Answer, f64)>,
    /// Something was heard that was not compared yet.
    is_new: bool,
    /// How far the film went on since something new was heard, in seconds.
    unheard: f64,
    /// How much of the film went by since the search began, in seconds.
    searched: f64,
    /// The ones that the inside of the file has the lines of. The voices of a few minutes can't say that they are wrong.
    proven: BTreeSet<String>,
    /// When something new was heard last, or when the search began.
    heard_at: Instant,
    /// How many seconds of talk there were, and how much was heard then.
    talked: (f64, f64),
    /// How far the search is, in percent, and what holds it up, as it was told.
    told_progress: Option<(u32, Option<Wait>, u32)>,
    /// What went wrong while hearing. Each is written down once.
    troubles: Vec<String>,
    /// How often it went wrong one after the other, and until when it is left alone.
    failed: usize,
    rests: Option<Instant>,
    /// Since when the player shows another video.
    strange: Option<Instant>,
    /// The best places to hear are looked for where the viewer is now.
    has_to_plan: bool,
    /// Where the viewer was at the last plan, and what it was good for.
    planned: Option<(f64, Goal)>,
    /// The sound that the player holds could be heard the last time.
    could_hear: bool,
}

impl Job {
    pub(super) fn new(mut request: Request, cancelled: Arc<AtomicBool>) -> Self {
        let tracks = std::mem::take(&mut request.tracks).into_iter();
        let candidates = tracks.map(|track| Candidate::new(track, request.refused));
        let mut candidates: Vec<Candidate> = candidates.collect();
        let mut shown = std::mem::take(&mut request.shown);
        if shown.is_empty() {
            shown.push(align::UNCHANGED);
        }
        for segment in &mut shown {
            segment.rate = talk::usual_speed(segment.rate);
        }
        let first = candidates.first_mut().filter(|_| request.answered);
        let earlier = first.map(|first| {
            (first.kept, first.saved) = (Some(shown.clone()), shown.clone());
            Answer {
                id: first.track.id.clone(),
                segments: shown,
            }
        });
        Self {
            candidates,
            viewer: request.time,
            knows_inside: false,
            strangers: BTreeSet::new(),
            inside: None,
            check: None,
            step: None,
            request,
            cancelled,
            answer: earlier.clone(),
            told: None,
            waits: None,
            earlier,
            early: None,
            rival: None,
            others: Vec::new(),
            fits: BTreeMap::new(),
            told_fits: BTreeMap::new(),
            told_no_match: false,
            told_others: false,
            told_strange: false,
            is_over: false,
            told_deaf: false,
            jumped: None,
            is_done: false,
            is_new: true,
            unheard: 0.0,
            searched: 0.0,
            proven: BTreeSet::new(),
            heard_at: Instant::now(),
            talked: (0.0, 0.0),
            told_progress: None,
            troubles: Vec::new(),
            failed: 0,
            rests: None,
            strange: None,
            has_to_plan: true,
            planned: None,
            could_hear: false,
        }
    }

    /// Whether a request only brings more subtitles to this search.
    fn goes_on(&self, request: &Request) -> bool {
        let first = self.candidates.first().map(|one| &one.track);
        let is_same = first
            .zip(request.tracks.first())
            .is_some_and(|(one, other)| one.id == other.id && one.cues == other.cues);
        let is_here = self.request.url == request.url
            && self.request.audio_track == request.audio_track
            && self.request.refused == request.refused;
        request.helped && !self.is_done && is_same && is_here
    }

    /// Goes on with more subtitles. What was heard and found out until now still counts.
    fn join(&mut self, mut request: Request, cancelled: Arc<AtomicBool>) {
        for track in std::mem::take(&mut request.tracks).into_iter().skip(1) {
            if !self.candidates.iter().any(|one| one.track.id == track.id) {
                // One of them can have more of the film than the first one, or be known to the inside of the file.
                self.knows_inside &= self.inside.is_some() && !track.can_replace;
                self.candidates.push(Candidate::new(track, request.refused));
            }
        }
        self.is_new = true;
        (self.request, self.cancelled) = (request, cancelled);
        // Who asks this way does not know yet what was told.
        self.told_fits.clear();
    }

    /// The sound that was heard until now was the one of another file.
    fn hear_again(&mut self) {
        let is_refused = self.request.refused;
        let candidates = std::mem::take(&mut self.candidates).into_iter();
        self.candidates = candidates
            .map(|one| Candidate::new(one.track, is_refused))
            .collect();
        (self.inside, self.check, self.step) = (None, None, None);
        (self.early, self.rival, self.earlier) = (None, None, None);
        self.waits = None;
        self.strangers.clear();
        self.fits.clear();
        self.others.clear();
        (self.told_no_match, self.told_others, self.told_strange) = (false, false, false);
        self.is_over = false;
        (self.answer, self.told) = (None, None);
        self.proven.clear();
        self.told_fits.clear();
        self.searched = 0.0;
        (self.talked, self.told_progress) = ((0.0, 0.0), None);
        self.heard_at = Instant::now();
        (self.has_to_plan, self.is_new) = (true, true);
    }

    /// Something went wrong. It is tried again, and the viewer is told once when nothing helps and nothing is on screen.
    fn fail(&mut self, error: &anyhow::Error) -> bool {
        self.note(error);
        let wait = TRY_AGAIN[self.failed.min(TRY_AGAIN.len() - 1)];
        self.rests = Some(Instant::now() + wait);
        self.failed += 1;
        self.failed == TOLD_AFTER && self.answer.is_none() && !self.request.answered
    }

    /// Whether the viewer waits for an answer.
    fn is_waiting(&self) -> bool {
        let is_first = self.answer.is_none() && !self.told_no_match && !self.told_deaf;
        !self.is_done && (is_first || self.jumped.is_some())
    }

    /// Notices when the viewer goes on somewhere else, where nothing was heard yet.
    fn follow(&mut self, viewer: f64, sound: &Sound) {
        let moved = viewer - self.viewer;
        self.viewer = viewer;
        if (0.0..JUMP).contains(&moved) {
            self.searched += moved;
        }
        // What was heard another time is no silence.
        if (0.0..JUMP).contains(&moved) && sound.missing(viewer, viewer + 2.0).is_some() {
            self.unheard += moved;
        }
        // The inside of the file knows every part of the video already.
        if self.trusts_inside() {
            return;
        }
        if !(0.0..JUMP).contains(&moved) && sound.missing(viewer, viewer + 2.0).is_some() {
            self.jumped = Some(Instant::now());
            self.has_to_plan = true;
        }
        if self.jumped.is_some_and(|jumped| jumped.elapsed() > HURRY) {
            self.jumped = None;
        }
    }

    /// What the inside of the file says about every subtitle. When it knows none of them, it says nothing.
    fn compared(&mut self, compared: &[Inside]) {
        let every = self.candidates.iter().zip(compared);
        let strange = every.filter(|(_, known)| matches!(known, Inside::Strange));
        self.strangers = strange.map(|(one, _)| one.track.id.clone()).collect();
        if !compared.iter().any(|one| matches!(one, Inside::Fits(..))) {
            return;
        }
        for (one, known) in self.candidates.iter().zip(compared) {
            let id = one.track.id.clone();
            match known {
                Inside::Fits(_, cover) => {
                    self.proven.insert(id.clone());
                    self.fits.insert(id, *cover);
                }
                // The voices may know better.
                Inside::Strange => {
                    self.fits.entry(id).or_insert(0.0);
                }
                Inside::Unknown => {}
            }
        }
    }

    /// Tells how the subtitles fit when that is not known yet.
    fn tell_fits(&mut self, send: Send) {
        if self.fits != self.told_fits {
            self.told_fits.clone_from(&self.fits);
            send(FITS, json!({ "id": self.request.id, "fits": self.fits }));
        }
    }

    /// Whether more is heard now. What was heard before a subtitle was chosen can be enough for it, so that is looked at
    /// first.
    fn hears(&self, heard: f64) -> bool {
        self.candidates.is_empty() || !self.is_new || heard < LEAST_FIRST
    }

    /// The film went on for long, and nothing of it could be heard.
    fn is_deaf(&self) -> bool {
        !self.told_deaf && self.is_waiting() && self.answer.is_none() && self.unheard > DEAF_AFTER
    }

    /// Something new was heard.
    fn heard(&mut self) {
        self.is_new = true;
        self.heard_at = Instant::now();
        self.unheard = 0.0;
        self.told_deaf = false;
    }

    /// Writes down what went wrong. It does not end the search, because the next part can be fine.
    fn note(&mut self, trouble: &anyhow::Error) {
        let trouble = format!("{trouble:#}");
        if self.troubles.len() < MOST_TROUBLES && !self.troubles.contains(&trouble) {
            eprintln!("Cannot hear the video: {trouble}");
            self.troubles.push(trouble);
        }
    }

    /// The answer after everything that was heard.
    pub(super) fn answer(&mut self, sound: &Sound) -> Option<Answer> {
        let answer = self.known(sound)?;
        let mut answer = self.finished(answer, sound);
        let earlier = self.earlier.as_ref().filter(|_| !self.trusts_inside());
        if let Some(earlier) = earlier.filter(|earlier| earlier.id == answer.id) {
            if let Some(first) = self.candidates.first() {
                let now = &answer.segments;
                answer.segments = first
                    .matching
                    .with_known_steps(sound, &earlier.segments, now);
            }
            answer.segments = talk::joined(&earlier.segments, &answer.segments, sound);
        }
        Some(answer)
    }

    /// The answer from the inside of the file when it has one, or from the voices.
    fn known(&mut self, sound: &Sound) -> Option<Answer> {
        if !self.request.refused {
            if let Some(answer) = self.corrected(sound, DOUBT) {
                return Some(self.stepped(answer, sound));
            }
        }
        let heard = self.listen(sound);
        let Some(corrected) = self.corrected(sound, DOUBT_REFUSED) else {
            return heard;
        };
        // Two ways to the same timing give one answer. The inside of the file knows the smallest differences, and where
        // nobody talks clearly it is still the best that is known.
        match heard {
            Some(heard) if self.agree(sound, &corrected, &heard) => Some(corrected),
            None if sound.seconds() >= USUAL && !self.is_rivalled() => Some(corrected),
            heard => heard,
        }
    }

    /// Whether two answers mean the same for most lines of the parts that were heard.
    fn agree(&self, sound: &Sound, one: &Answer, other: &Answer) -> bool {
        let Some(first) = self.candidates.first().filter(|_| one.id == other.id) else {
            return false;
        };
        let (mut same, mut all) = (0, 0);
        for cue in &first.track.cues {
            let at = |answer: &Answer| align::shown(&answer.segments, cue.start).next();
            let Some(time) = at(one).filter(|at| sound.missing(*at, at + 2.0).is_none()) else {
                continue;
            };
            all += 1;
            same += u32::from(at(other).is_some_and(|other| (other - time).abs() <= SAME_ANSWER));
        }
        all > 0 && same * 5 >= all * 4
    }

    /// What the inside of the file says about the first subtitle, moved when the voices clearly say something else.
    fn corrected(&self, sound: &Sound, doubt: f64) -> Option<Answer> {
        let inside = self.inside.as_ref()?;
        let track = &self.candidates.first()?.track;
        let later = talk::correction(&align::moved(&track.cues, &inside.segments), sound, doubt);
        Some(inside.later(later))
    }

    /// The inside of a file can be made of the subtitles of two releases too. Where the voices clearly say for minutes that
    /// its lines belong to another time, they follow the voices there.
    fn stepped(&mut self, answer: Answer, sound: &Sound) -> Answer {
        let answer = answer.with_steps(&self.steps_before(&answer));
        let Some(track) = self.candidates.first().map(|one| &one.track) else {
            return answer;
        };
        if self.check.as_ref().is_none_or(|(of, _)| *of != answer) {
            let lines = align::moved(&track.cues, &answer.segments);
            self.check = Some((answer.clone(), Match::new(&lines, CHECK_RANGE).by_voices()));
        }
        let timing = self.check.as_mut().and_then(|(_, check)| check.fit(sound));
        let steps = timing.map_or_else(Vec::new, |timing| talk::steps(&timing));
        answer.with_steps(&steps)
    }

    /// The steps that the voices found on top of the inside of the file when the film was watched before. They stay until
    /// the voices say something else there. Where the inside of the file has a clear step of its own it knows better.
    fn steps_before(&self, answer: &Answer) -> Vec<(f64, f64)> {
        let earlier = self.earlier.as_ref().filter(|one| one.id == answer.id);
        let Some((earlier, first)) = earlier.zip(self.candidates.first()) else {
            return Vec::new();
        };
        let is_same =
            |time: f64| (answer.line_at(time) - earlier.line_at(time)).abs() < talk::CLEARLY_MOVED;
        let lines = align::moved(&first.track.cues, &answer.segments);
        let same = lines.iter().filter(|line| is_same(line.start));
        // Otherwise it was found without the inside of the file, which knows better.
        if same.count() * PART_THAT_IS_SAME < lines.len() {
            return Vec::new();
        }
        // A time that did not know a cut heard only one side of it, and says nothing about the other.
        let (inside, before) = (jumps(&answer.segments), jumps(&earlier.segments));
        // One the other way close by does not hide it.
        let like = |jumps: &[(f64, f64)], cut: &(f64, f64)| -> f64 {
            let near = jumps
                .iter()
                .filter(|jump| (jump.0 - cut.0).abs() <= SAME_BORDER);
            near.map(|jump| jump.1).filter(|by| by * cut.1 > 0.0).sum()
        };
        let mut cuts = inside
            .iter()
            .filter(|cut| cut.1.abs() >= talk::CLEARLY_MOVED);
        if cuts.any(|cut| (like(&before, cut) - like(&inside, cut)).abs() >= cut.1.abs() / 2.0) {
            return Vec::new();
        }
        let both = earlier.segments.iter().chain(&answer.segments);
        let mut borders: Vec<f64> = both.map(|one| one.from).collect();
        borders.sort_by(f64::total_cmp);
        let moved = |from: f64| {
            let (old, new) = earlier.part_at(from).zip(answer.part_at(from))?;
            ((old.rate - new.rate).abs() < 1e-6).then_some(old.offset - new.offset)
        };
        // Nothing that the voices found has a speed of its own.
        let parts = borders
            .iter()
            .map(|from| (*from, moved(*from).unwrap_or(0.0)));
        let mut parts: Vec<(f64, f64)> = parts.collect();
        parts.dedup_by(|part, before| (part.1 - before.1).abs() < talk::SMALL_MOVE);
        let end = lines.last().map_or(0.0, |line| line.end);
        let mut steps: Vec<(f64, f64)> = Vec::new();
        for (index, (from, later)) in parts.iter().enumerate() {
            let until = parts.get(index + 1).map_or(end, |next| next.0);
            // It isn't so short either.
            let is_long = until - from >= talk::SHORTEST_PART;
            let later = if is_long { *later } else { 0.0 };
            let now = steps.last().map_or(0.0, |step| step.1);
            let step = talk::worth_a_step(later, now);
            if (step - now).abs() >= talk::SMALL_MOVE {
                steps.push((*from, step));
            }
        }
        // The voices could never say that a wrong one of these is wrong.
        if steps.iter().any(|step| step.1.abs() >= CHECK_RANGE) {
            return Vec::new();
        }
        steps
    }

    /// An answer with the last small step, which brings its lines to the talk.
    fn finished(&mut self, answer: Answer, sound: &Sound) -> Answer {
        let mut tracks = self.candidates.iter().map(|one| &one.track);
        let Some(track) = tracks.find(|track| track.id == answer.id) else {
            return answer;
        };
        // More sound moves the answer itself a little too. The lines stay where the step brought them.
        let before = self.step.as_ref().filter(|(of, _)| of.id == answer.id);
        let before = before.and_then(|(of, step)| {
            let moved = |time: f64| of.line_at(time) - answer.line_at(time);
            let together = moved_together(sound.times().map(moved).collect())?;
            // The step can be in the part that the viewer sees now already.
            let is_here = (moved(self.viewer) - together).abs() <= UNEVEN;
            is_here.then_some(step - together)
        });
        let lead = Lead::of(&align::moved(&track.cues, &answer.segments), sound);
        let step = lead.map_or(before.unwrap_or(0.0), |lead| lead.step(before));
        if before.is_none() || before != Some(step) {
            self.step = (step != 0.0).then(|| (answer.clone(), step));
        }
        answer.later(step)
    }

    /// The answer of the voices, when it is likely enough where the viewer is.
    fn listen(&mut self, sound: &Sound) -> Option<Answer> {
        let viewer = self.viewer;
        let (first, others) = self.candidates.split_first_mut()?;
        first.hear(sound, viewer);
        let is_clear = first.clear(viewer).is_some();
        others
            .iter_mut()
            .filter(|other| !is_clear || other.track.can_replace)
            .for_each(|other| other.hear(sound, viewer));
        if self.is_over {
            let all = self.candidates.iter_mut();
            all.for_each(|one| one.is_steady = one.clear_since.is_some());
        }
        let is_open = sound.seconds() < CHOICE_ENDS;
        for one in &self.candidates {
            // The voices show the time of a subtitle, and the inside of the file knows also how much of the film it has.
            if one.clear(viewer).is_some() {
                let known = self.fits.entry(one.track.id.clone()).or_insert(1.0);
                if *known == 0.0 {
                    *known = 1.0;
                }
            }
        }
        self.replace(is_open);

        if self.is_rivalled() {
            return None;
        }
        let settled = self.candidates.first_mut()?.settled(viewer);
        let (first, others) = self.candidates.split_first()?;
        if let Some(timing) = first.clear(viewer) {
            // After a jump it can be the timing of the other parts still.
            let is_heard = sound.missing(viewer, viewer + HEARD_THERE).is_none();
            if is_heard && timing.is_sure(viewer) {
                self.jumped = None;
            }
            let answer = Answer {
                id: first.track.id.clone(),
                segments: settled.unwrap_or_else(|| timing.segments.clone()),
            };
            // It does not need the help of the others any more.
            let mut number = 0;
            self.candidates.retain(|candidate| {
                number += 1;
                number == 1 || is_open && candidate.track.can_replace
            });
            return Some(answer);
        }
        // Another subtitle can be clearer, and this one follows it.
        let mut helpers: Vec<_> = others
            .iter()
            .filter_map(|other| Some((other.clear(viewer)?, &other.track)))
            .map(|(timing, track)| {
                let reference = align::moved(&track.cues, &timing.segments);
                let moves = align::shown(&timing.segments, viewer).next();
                (timing.chance(viewer), moves.unwrap_or(viewer), reference)
            })
            .collect();
        helpers.sort_by(|a, b| b.0.total_cmp(&a.0));
        let to = |track: &Subtitle, reference: &[Cue]| {
            fit_answer(&track.id, align::to_cues(&track.cues, reference)?)
        };
        let (chance, moves, reference) = helpers.first()?;
        if *chance < LIKELY_HELPER {
            return None;
        }
        let Some(answer) = to(&first.track, reference) else {
            let others = others.iter().map(|other| &other.track);
            self.others = others.filter_map(|track| to(track, reference)).collect();
            return None;
        };
        let same: Vec<_> = helpers
            .iter()
            .filter(|(_, _, reference)| {
                to(&first.track, reference).is_some_and(|other| self.agree(sound, &answer, &other))
            })
            .collect();
        let is_most = same.len() * 2 > helpers.len()
            && same
                .iter()
                .any(|other| (other.1 - moves).abs() > SAME_ANSWER);
        can_follow(*chance, is_most, is_open).then_some(answer)
    }

    /// Nobody reads a timing yet, and it can soon be the one of another subtitle.
    fn is_rivalled(&self) -> bool {
        self.rival.is_some() && self.answer.is_none()
    }

    /// Puts another subtitle in the place of the first one when it fits clearly better. That happens only once, and what
    /// somebody reads already is changed only while the choice is open.
    fn replace(&mut self, is_open: bool) {
        let rival = self.rival.take();
        let is_on_screen = self.answer.is_some() || self.request.answered;
        if is_on_screen && !is_open {
            return;
        }
        let lead = if is_on_screen { LEAD_LATER } else { LEAD_FIRST };
        let Some(first) = self.candidates.first() else {
            return;
        };
        let least = first.fits() + lead;
        let candidates = self.candidates.iter().enumerate().skip(1);
        let better = candidates
            .filter(|(_, other)| other.track.can_replace && other.fits() > least)
            .filter_map(|(index, other)| Some((index, other, other.clear(self.viewer)?)))
            .max_by(|a, b| a.1.fits().total_cmp(&b.1.fits()));
        let Some((index, better, timing)) = better else {
            return;
        };
        let answer = Answer {
            id: better.track.id.clone(),
            segments: timing.segments.clone(),
        };
        let chance = better.chance(self.viewer);
        let (rival, _) = Early::after(rival, answer, chance, self.viewer);
        if !rival.waited() {
            self.rival = Some(rival);
            return;
        }
        self.candidates.swap(0, index);
        // All of that was about the one before.
        (self.inside, self.check, self.step) = (None, None, None);
        self.knows_inside = false;
        let tracks = self.candidates.iter_mut().map(|one| &mut one.track);
        tracks.for_each(|track| track.can_replace = false);
        // It does not wait twice.
        self.early = Some(rival);
    }

    /// Whether the inside of the file tells the timing. Who did not accept it waits for the voices.
    fn trusts_inside(&self) -> bool {
        self.inside.is_some() && !self.request.refused
    }

    /// Whether more sound can still change what the voices say where the viewer is.
    fn is_unsure(&self) -> bool {
        let timing = self
            .candidates
            .first()
            .and_then(|one| one.clear(self.viewer));
        let is_sure = timing.is_some_and(|timing| timing.is_sure(self.viewer));
        self.is_waiting() || !self.trusts_inside() && !is_sure
    }

    /// What more sound from somewhere else would be good for. `is_heard` tells whether what the player holds can be heard.
    fn goal(&self, video: &Video, is_heard: bool) -> Option<Goal> {
        if self.is_unsure() {
            return Some(Goal::Timing);
        }
        // Without the places in the file this would cost more than it is worth.
        let is_cheap = video.direct.is_some() && video.sound.seconds() < INSIDE_CHECKED;
        if self.trusts_inside() {
            return is_cheap.then_some(Goal::Check);
        }
        (!is_heard).then_some(Goal::Follow)
    }

    /// Whether the places to hear have to be looked for, where the viewer is now.
    fn plans(&mut self, goal: Goal, is_idle: bool) -> bool {
        let is_old = self.planned.is_none_or(|(viewer, before)| {
            let again = match goal {
                Goal::Timing => PLAN_AGAIN,
                Goal::Follow => FOLLOW_AGAIN,
                Goal::Check => f64::INFINITY,
            };
            before != goal || is_idle && (self.viewer - viewer).abs() >= again
        });
        let has_to = std::mem::take(&mut self.has_to_plan) || is_old;
        if has_to {
            self.planned = Some((self.viewer, goal));
        }
        has_to
    }

    /// The parts that the player holds are left to it as long as they can be heard there. After that they are planned
    /// again.
    fn leave_to_player(&mut self, is_heard: bool) {
        self.has_to_plan |= self.could_hear && !is_heard;
        self.could_hear = is_heard;
    }

    /// Hears where the subtitle says that people talk the most, as long as that helps.
    fn look_ahead(
        &mut self,
        video: &mut Video,
        mpv: Option<&libmpv2::Mpv>,
        duration: f64,
    ) -> anyhow::Result<Vec<Voices>> {
        let is_heard = video.direct.is_some() && video.ear.can_hear();
        self.leave_to_player(is_heard);
        let Some(goal) = self.goal(video, is_heard) else {
            video.scout.rest();
            return Ok(Vec::new());
        };
        // The old server gives a torrent in order. Reading it somewhere else slows the film down.
        let can_read = !is_server_address(&video.url) || server::engine::Engine::last().is_some();
        let Some(mpv) = mpv.filter(|_| !self.candidates.is_empty()) else {
            return Ok(Vec::new());
        };
        // The inside of the file can have the answer, and it tells where the sound is.
        if !self.knows_inside || !can_read || duration <= 0.0 {
            return Ok(Vec::new());
        }
        let number = |name: &str| mpv.get_property::<f64>(name).ok();
        let Some(channels) = number("current-tracks/audio/demux-channel-count") else {
            return Ok(Vec::new());
        };
        let playing = local_file::path(&self.request.url)
            .is_none()
            .then(|| Playing {
                held: number("demuxer-cache-duration").unwrap_or(0.0),
                waits: mpv.get_property("paused-for-cache").unwrap_or(false),
                bytes_per_second: number("file-size").unwrap_or(0.0) / duration,
                size: number("file-size").unwrap_or(0.0),
                is_heard,
            });
        let way = match &video.direct {
            Some(direct) => Way::Direct(direct.clone()),
            None => Way::Opened(Audio::known(&self.request.url, self.request.audio_track)),
        };
        let (scout, viewer) = (&mut video.scout, self.viewer);
        if self.plans(goal, scout.is_idle()) {
            // Where the lines are in the film, as far as that is known.
            let segments = self.inside.iter().flat_map(|inside| &inside.segments);
            let segments: Vec<Segment> = segments.copied().collect();
            let cues = &self.candidates[0].track.cues;
            let known = (!segments.is_empty()).then(|| align::moved(cues, &segments));
            let cues = known.as_ref().unwrap_or(cues);
            scout.plan(goal, cues, viewer, duration);
        }
        let how = (&*ffmpeg::folder()?, &way, channels >= 5.0);
        Ok(scout.step(how, &video.sound, viewer, playing))
    }

    /// Whether a line is shown soon where the viewer is, with this answer or without it.
    fn comes_soon(&self, answer: &Answer) -> bool {
        let soon = self.viewer..self.viewer + SOON;
        let track = self.candidates.first().map(|first| &first.track);
        track.is_some_and(|track| {
            track.cues.iter().any(|cue| {
                let mut shown = align::shown(&answer.segments, cue.start);
                soon.contains(&cue.start) || shown.any(|time| soon.contains(&time))
            })
        })
    }

    /// The chance that an answer is right where the viewer is.
    fn chance(&self, answer: &Answer) -> f64 {
        // The inside of the file does not guess.
        if self.trusts_inside() {
            return 1.0;
        }
        let mut all = self.candidates.iter();
        let own = all.find(|one| one.track.id == answer.id);
        own.map_or(0.0, |one| one.chance(self.viewer))
    }

    /// Whether an answer can be told already. The first one can still be a little wrong, and a number that changes right
    /// after it was told is worse than one that comes a moment later.
    fn is_steady(&mut self, answer: &Answer, sound: &Sound) -> bool {
        let is_late = self.told_no_match || sound.seconds() >= CHOICE_ENDS;
        let chance = self.chance(answer);
        if self.answer.is_some() || is_late || chance >= CERTAIN || self.comes_soon(answer) {
            return true;
        }
        let before = self.early.take();
        let (early, is_same) = Early::after(before, answer.clone(), chance, self.viewer);
        self.early = Some(early);
        // New sound can come with every step, and then nobody else looks how long it waits.
        is_same && chance >= LIKELY || self.held_back().is_some()
    }

    /// The first answer, when it waited long enough or a line comes soon now.
    fn held_back(&self) -> Option<Answer> {
        let early = self.early.as_ref().filter(|_| self.answer.is_none())?;
        let is_time = early.waited() || self.comes_soon(&early.answer);
        is_time.then(|| early.answer.clone())
    }

    /// Puts an answer on screen, unless it says the same as the one that is there. Every new one is drawn again, so one
    /// that changes nothing that the viewer notices soon waits for the next ones.
    pub(super) fn show(&mut self, answer: &Answer) -> bool {
        self.waits = None;
        let first = self.candidates.first();
        let before = self.answer.as_ref().zip(first);
        let before = before.filter(|(before, _)| before.id == answer.id);
        if let Some((before, first)) = before {
            let moves = |least| {
                let cues = first.track.cues.iter();
                cues.flat_map(move |cue| moves(cue, &before.segments, &answer.segments, least))
            };
            if moves(SMALLEST_STEP).next().is_none() {
                return false;
            }
            let soon = self.viewer - NEAR..self.viewer + NEAR;
            let is_seen = moves(NOTICED).any(|time| soon.contains(&time));
            let is_fresh = self.told.is_some_and(|told| told.elapsed() < TOLD_JUST_NOW);
            if is_fresh && !is_seen {
                self.waits = Some(answer.clone());
                return false;
            }
        }
        self.put(answer);
        true
    }

    /// An answer is on screen.
    fn put(&mut self, answer: &Answer) {
        self.answer = Some(answer.clone());
        self.told = Some(Instant::now());
        self.waits = None;
    }

    /// An answer that was found before and can be told now.
    fn left(&mut self) -> Option<Answer> {
        let answer = self.held_back().or_else(|| self.waits.take())?;
        self.show(&answer).then_some(answer)
    }

    /// Whether it is time to say that the subtitle does not fit.
    pub(super) fn is_hopeless(&self, sound: &Sound, duration: f64) -> bool {
        if is_all_of(sound, duration) || self.is_too_long(duration) {
            return true;
        }
        let Some(first) = self.candidates.first() else {
            return false;
        };
        // A clear timing only has to stay the same for a little while.
        first.clear_since.is_none()
            && (sound.seconds() >= LONG_ENOUGH
                || self.others.len() >= ENOUGH_OTHERS
                || self.is_known(first))
    }

    /// How many lines it takes until one that nothing speaks for is known.
    fn enough_for(&self, one: &Candidate) -> f64 {
        if self.strangers.contains(&one.track.id) {
            ASKED_OF_STRANGER
        } else if self.is_another_video() {
            ASKED_OF_ANOTHER_VIDEO
        } else {
            ASKED
        }
    }

    /// Whether so much was heard that a subtitle without an answer gets none soon.
    fn is_known(&self, one: &Candidate) -> bool {
        let enough = match (one.is_likely(), self.is_another_video()) {
            (true, false) => ASKED_WHEN_LIKELY,
            (true, true) => ASKED,
            (false, _) => self.enough_for(one),
        };
        one.asked >= enough
    }

    /// Whether nothing that was found for the film fits this video.
    fn is_another_video(&self) -> bool {
        let first = self.candidates.first().map(|first| &first.track.id);
        let others = self.fits.iter().filter(|(id, _)| Some(*id) != first);
        others.filter(|(_, fits)| **fits == 0.0).count() >= ENOUGH_STRANGERS
            && self.fits.values().all(|fits| *fits == 0.0)
    }

    /// How far the search for a subtitle is after so many lines, from 0 to 1. It goes on where another one would be over.
    fn progress(&self, one: &Candidate, sound: &Sound) -> f64 {
        let enough = self.enough_for(one);
        let rest = (one.asked - enough) / (ASKED_WHEN_LIKELY - enough);
        let by_lines = FIRST_PROGRESS * (one.asked / enough).min(1.0)
            + (MOST_PROGRESS - FIRST_PROGRESS) * rest.clamp(0.0, 1.0);
        // Everything that is heard moves it, also where the subtitle has no line.
        let by_time = MOST_PROGRESS * (sound.seconds() / LONG_ENOUGH).min(1.0);
        (1.0 - (1.0 - by_lines) * (1.0 - by_time)).min(MOST_PROGRESS)
    }

    /// Whether the first one is for another film, and not only one that nobody can say anything about.
    fn is_strange(&self) -> bool {
        let first = self.candidates.first();
        self.others.len() >= ENOUGH_OTHERS
            || first.is_some_and(|first| self.fits.get(&first.track.id) == Some(&0.0))
    }

    /// Whether the search went on for so long that nobody waits any more.
    fn is_too_long(&self, duration: f64) -> bool {
        let rest = duration - self.viewer;
        self.searched >= LONG_SEARCH || duration > 0.0 && self.searched >= rest
    }

    /// The viewer has to hear how it stands now, whatever was heard.
    fn is_overdue(&self, duration: f64) -> bool {
        let is_told = self.answer.is_some() || self.told_no_match || self.is_rivalled();
        !is_told && self.is_too_long(duration)
    }

    /// Whether the first one is for another film. The list says it then too.
    fn blame_first(&mut self) -> bool {
        let is_strange = self.is_strange();
        if let Some(first) = self.candidates.first().filter(|_| is_strange) {
            self.fits.insert(first.track.id.clone(), 0.0);
        }
        is_strange
    }

    /// Whether others that fit were found after the viewer heard that this one does not. True only once.
    fn has_new_others(&mut self) -> bool {
        let is_new = !self.told_others && !self.others.is_empty();
        self.told_others |= is_new;
        is_new
    }

    /// Whether it is known now that the first one is for another film, after the viewer heard that nobody can say. True
    /// only once.
    fn is_strange_after_all(&mut self) -> bool {
        let is_new = !self.told_strange && self.is_strange();
        self.told_strange |= is_new;
        is_new
    }

    /// The subtitles for which nothing speaks after all of that have none of the talk in its time.
    fn find_strangers(&mut self) {
        if self.trusts_inside() {
            return;
        }
        // What is known about the others counts for the first one, so it comes last.
        let others = 1..self.candidates.len();
        for index in others.chain(0..self.candidates.len().min(1)) {
            let one = &self.candidates[index];
            // The viewer took back the timing of the first one, and of no other.
            let is_refused = index == 0 && self.request.refused;
            let is_proven = self.proven.contains(&one.track.id) && !is_refused;
            let is_luck = !one.is_likely() || self.is_another_video();
            if !is_proven && one.clear_since.is_none() && is_luck && self.is_known(one) {
                self.fits.insert(one.track.id.clone(), 0.0);
            }
        }
    }

    /// Tells how far the search is and what holds it up. At the end of it there is always an answer: the timing, or that
    /// there is none.
    fn tell_progress(&mut self, sound: &Sound, send: Send) {
        let Some(first) = self.candidates.first().filter(|_| self.is_waiting()) else {
            return;
        };
        if self.answer.is_some() {
            return;
        }
        let (talk, seconds) = (sound.talk(), sound.seconds());
        // A shout in the music is no talk.
        if talk >= self.talked.0 + LEAST_TALK {
            self.talked = (talk, seconds);
        }
        let wait = if self.told_deaf || self.heard_at.elapsed() >= NO_SOUND {
            Some(Wait::Sound)
        } else if seconds - self.talked.1 >= NO_TALK {
            Some(Wait::Talk)
        } else {
            None
        };
        // It never goes back, also when it takes longer than it seemed.
        let before = self.told_progress.map_or(0, |told| told.0);
        let progress = ((1000.0 * self.progress(first, sound)) as u32).max(before);
        let told = (progress, wait, (seconds / NEW_SOUND) as u32);
        if self.told_progress != Some(told) {
            self.told_progress = Some(told);
            send(
                PROGRESS,
                json!({
                    "id": self.request.id,
                    "progress": f64::from(progress) / 1000.0,
                    "heard": told.2,
                    "waits": wait.map(Wait::name),
                }),
            );
        }
    }
}

/// Whether nearly all of a film was heard.
fn is_all_of(sound: &Sound, duration: f64) -> bool {
    duration > 0.0 && sound.seconds() >= duration * ALMOST_ALL
}

/// How far an answer moved in most of what was heard. Nothing when it is another answer now, or when its parts did not
/// move together. One part of many that found a better place is no reason to forget the last small step.
fn moved_together(mut moves: Vec<f64>) -> Option<f64> {
    moves.sort_by(f64::total_cmp);
    let middle = *moves.get(moves.len() / 2)?;
    let near = moves.iter().filter(|one| (*one - middle).abs() <= UNEVEN);
    let is_most = near.count() * 3 >= moves.len() * 2;
    (is_most && middle.abs() <= SAME_BASE).then_some(middle)
}

/// Whether a subtitle can follow another one with this chance.
fn can_follow(chance: f64, others_agree: bool, is_open: bool) -> bool {
    chance >= CERTAIN_HELPER || chance >= LIKELY_HELPER && (others_agree || !is_open)
}

/// How far the line that is on screen at a time with one timing is from there with another one, in seconds.
fn moved_at(one: &[Segment], other: &[Segment], time: f64) -> f64 {
    let part = |all: &[Segment], time: f64| {
        let next = all.partition_point(|part| part.from <= time);
        all.get(next.max(1) - 1).copied()
    };
    let (Some(one), Some(other)) = (part(one, time), part(other, time)) else {
        return f64::INFINITY;
    };
    let line = (time - one.offset) / one.rate;
    (other.offset + line * other.rate - time).abs()
}

/// The times at which a line was and will be on screen, when it moves by more than `least`.
fn moves(cue: &Cue, before: &[Segment], after: &[Segment], least: f64) -> Vec<f64> {
    let times = |all: &[Segment]| align::on_screen(all, cue.start);
    let (mut before, after) = (times(before), times(after));
    let mut both = before.iter().zip(&after);
    let is_same = before.len() == after.len();
    if is_same && both.all(|(before, after)| (before - after).abs() <= least) {
        return Vec::new();
    }
    before.extend(after);
    before
}

pub struct Engine {
    mpv: Option<Arc<libmpv2::Mpv>>,
    video: Option<Video>,
    job: Option<Job>,
}

type Send<'a> = &'a dyn Fn(&str, Value);

impl Engine {
    pub fn new(mpv: Option<Arc<libmpv2::Mpv>>) -> Self {
        Self {
            mpv,
            video: None,
            job: None,
        }
    }

    pub fn start(&mut self, request: Request, cancelled: Arc<AtomicBool>) {
        let video = self.video.as_mut().filter(|video| video.is_of(&request));
        let is_asked = !request.tracks.is_empty() && !request.helped;
        if let Some(video) = video.filter(|_| is_asked) {
            video.try_again();
        }
        if let Some(job) = self.job.as_mut().filter(|job| job.goes_on(&request)) {
            return job.join(request, cancelled);
        }
        self.job = Some(Job::new(request, cancelled));
    }

    pub fn stop(&mut self) {
        self.job = None;
        self.video = None;
    }

    /// This video broke something, so it is left alone until somebody asks again.
    pub fn give_up(&mut self, send: Send) {
        eprintln!("The sync of the subtitles broke");
        if let Some(video) = &mut self.video {
            // What was heard of it may be what broke it.
            video.unsaved = 0.0;
        }
        self.video = None;
        if let Some(job) = self.job.take() {
            let error = "the sync broke";
            send(
                RESULT,
                json!({ "id": job.request.id, "error": error, "over": true }),
            );
        }
    }

    /// How long to wait before the next step, or nothing when there is nothing to do.
    pub fn pause(&self) -> Option<Duration> {
        let job = self.job.as_ref().filter(|job| !job.is_done)?;
        // Nobody waits before there is a subtitle.
        let sound = self
            .video
            .as_ref()
            .map_or(0.0, |video| video.sound.seconds());
        Some(if job.candidates.is_empty() && sound >= HEARD_BEFORE {
            PAUSE_SLOW
        } else if job.is_waiting() && !job.candidates.is_empty() {
            PAUSE_FIRST
        } else {
            PAUSE_LATER
        })
    }

    /// Hears what is new, and tells what it means.
    pub fn step(&mut self, send: Send) {
        let Some(job) = self.job.as_mut().filter(|job| !job.is_done) else {
            return;
        };
        let url = &job.request.url;
        if local_file::path(url).is_none() && !url.starts_with("http") {
            job.is_done = true;
            let error = "this address cannot be read";
            return send(
                RESULT,
                json!({ "id": job.request.id, "error": error, "over": true }),
            );
        }
        if job.rests.is_some_and(|until| Instant::now() < until) {
            return;
        }
        match work(job, &mut self.video, &self.mpv, send) {
            Ok(()) => job.failed = 0,
            Err(_) if job.cancelled.load(Ordering::Relaxed) => {}
            Err(error) => {
                if job.fail(&error) {
                    send(
                        RESULT,
                        json!({ "id": job.request.id, "error": format!("{error:#}") }),
                    );
                }
            }
        }
    }
}

fn work(
    job: &mut Job,
    video: &mut Option<Video>,
    mpv: &Option<Arc<libmpv2::Mpv>>,
    send: Send,
) -> anyhow::Result<()> {
    if video
        .as_ref()
        .is_none_or(|video| !video.is_of(&job.request))
    {
        *video = None;
        *video = Some(Video::open(&job.request, mpv.clone()));
    }
    let Some(video) = video.as_mut() else {
        return Ok(());
    };
    video.rename(&job.request.file);
    // The subtitles are still on their way. Whatever is known of the film by then makes their answer come sooner.
    let has_subtitles = !job.candidates.is_empty();
    let playing = |name: &str| {
        mpv.as_ref()
            .and_then(|mpv| mpv.get_property::<f64>(name).ok())
    };
    if let Some(mpv) = mpv {
        let path = mpv.get_property::<String>("path").unwrap_or_default();
        if !is_video(&path, &job.request.url) {
            let since = *job.strange.get_or_insert_with(Instant::now);
            if since.elapsed() > OPEN_TIMEOUT {
                anyhow::bail!("the player shows another video");
            }
            return Ok(());
        }
        job.strange = None;
    }

    let size = playing("file-size").filter(|size| *size > 0.0);
    let plays = *video.plays.get_or_insert_with(Instant::now);
    let had = video.size;
    let is_new = video.know(size, mpv.is_some() && plays.elapsed() < SIZE_COMES);
    if had > 0 && video.size == 0 {
        // It was another file, so what it said is worth nothing.
        job.hear_again();
        send(
            FITS,
            json!({ "id": job.request.id, "fits": {}, "again": true }),
        );
        video.scout.rest();
    }
    // It could not be read the first time, and now there is something to compare with.
    if is_new && job.inside.is_none() {
        job.knows_inside = false;
    }
    let has_to_compare = has_subtitles && !job.knows_inside;
    if let Some(inside) = video.embedded.as_ref().filter(|_| has_to_compare) {
        let compared = compare(inside, &job.candidates, &job.cancelled);
        if job.cancelled.load(Ordering::Relaxed) {
            return Ok(());
        }
        job.knows_inside = true;
        job.compared(&compared);
        job.tell_fits(send);
        if let Some(answer) = from_embedded(&job.candidates, compared) {
            let first = job.candidates.first().map(|first| &first.track.id);
            let answer = if first == Some(&answer.id) {
                job.inside = Some(answer);
                // Who did not accept it waits for the voices.
                job.corrected(&video.sound, DOUBT)
                    .filter(|_| !job.request.refused)
                    .map(|answer| job.stepped(answer, &video.sound))
                    .map(|answer| job.finished(answer, &video.sound))
            } else {
                // The app asks again for the one that takes the place of the first one.
                job.is_done = true;
                Some(answer)
            };
            if let Some(answer) = answer {
                job.put(&answer);
                send(
                    RESULT,
                    json!({ "id": job.request.id, "method": "embedded", "answer": answer }),
                );
                return Ok(());
            }
        }
    }

    let viewer = playing("time-pos").or(mpv.is_none().then_some(job.request.time));
    if let Some(viewer) = viewer {
        job.follow(viewer, &video.sound);
    }
    let duration = playing("duration").unwrap_or(job.request.duration);
    for voices in job.look_ahead(video, mpv.as_deref(), duration)? {
        video.sound.add(&voices);
        video.unsaved += voices.length();
        job.heard();
    }
    // Whoever read the sound passed the lines inside the file too.
    if let Some(direct) = &video.direct {
        for passed in direct.passed() {
            video.sound.see(&passed);
            // They pass also where the sound itself cannot be heard. Who asked for the voices gets nothing from them.
            job.is_new |= !job.request.refused;
        }
    }
    if job.hears(video.sound.seconds()) {
        let least = least(job.is_waiting(), video.sound.seconds());
        let heard = video.ear.hear(
            &ffmpeg::folder()?,
            &video.sound,
            viewer,
            duration,
            least,
            video.direct.as_deref(),
            &job.cancelled,
        );
        match heard {
            Ok(Some(voices)) => {
                video.sound.add(&voices);
                video.unsaved += voices.length();
                job.heard();
                if video.unsaved >= SAVE_EVERY {
                    video.save();
                }
            }
            Ok(None) => {}
            // Without a player there is no other way to hear it.
            Err(error) if mpv.is_none() => return Err(error),
            Err(error) => job.note(&error),
        }
    }
    if job.cancelled.load(Ordering::Relaxed) {
        return Ok(());
    }
    if !has_subtitles {
        // Without a player there is nothing to wait for.
        job.is_done = mpv.is_none();
        return Ok(());
    }
    job.tell_progress(&video.sound, send);
    let id = job.request.id;
    if job.is_deaf() {
        eprintln!("Nothing of the video can be heard");
        // Nobody waits any more, but it goes on: the source can get better.
        job.told_deaf = true;
        send(
            RESULT,
            json!({ "id": id, "method": "audio", "answer": null, "deaf": true }),
        );
    }
    let tell = |answer: &Answer| {
        send(
            RESULT,
            json!({ "id": id, "method": "audio", "answer": answer }),
        );
    };
    let is_decided = job.rival.as_ref().is_some_and(Early::waited);
    if !std::mem::take(&mut job.is_new) && !is_decided && !job.is_overdue(duration) {
        if let Some(answer) = job.left() {
            tell(&answer);
        }
        return Ok(());
    }

    job.is_over = is_all_of(&video.sound, duration);
    let answer = job.answer(&video.sound);
    job.find_strangers();
    // Nobody asks the voices any more once the inside of the file has the answer.
    job.rival = job.rival.take().filter(|_| !job.trusts_inside());
    job.tell_fits(send);
    let is_steady = answer
        .as_ref()
        .is_some_and(|answer| job.is_steady(answer, &video.sound));
    if answer.is_none() {
        job.early = None;
    }
    match answer {
        Some(answer) if is_steady => {
            if job.show(&answer) {
                tell(&answer);
            }
        }
        None if job.answer.is_some() || job.is_rivalled() => {}
        None if job.told_no_match => {
            // Both are asked, so one message is enough for both.
            if job.has_new_others() | job.is_strange_after_all() {
                let strange = job.blame_first();
                job.tell_fits(send);
                send(RESULT, no_match(id, &job.others, strange));
            }
        }
        None if job.is_hopeless(&video.sound, duration) => {
            let strange = job.blame_first();
            (job.told_no_match, job.told_strange) = (true, strange);
            job.told_others = !job.others.is_empty();
            job.tell_fits(send);
            send(RESULT, no_match(id, &job.others, strange));
        }
        _ => {}
    }
    Ok(())
}

/// There is no timing for a subtitle, because it is `strange` to the film or because nobody can say.
fn no_match(id: u64, others: &[Answer], strange: bool) -> Value {
    json!({ "id": id, "method": "audio", "answer": null, "others": others, "strange": strange })
}

fn fit_answer(id: &str, fit: Fit) -> Option<Answer> {
    fit.is_good().then(|| Answer {
        id: id.to_owned(),
        segments: fit.segments,
    })
}

/// What the subtitles inside the file say about another one.
#[derive(Debug)]
enum Inside {
    /// Its timing, and how much of their talk it has.
    Fits(Answer, f64),
    /// It belongs to another video.
    Strange,
    /// There is too little to compare.
    Unknown,
}

fn compare(inside: &[Track], candidates: &[Candidate], cancelled: &AtomicBool) -> Vec<Inside> {
    let compare = |(index, Candidate { track, .. }): (usize, &Candidate)| {
        let mut is_known = false;
        let mut best: Option<Fit> = None;
        let mut fullest: &[Cue] = &[];
        for reference in inside {
            let is_enough = reference.cues.len() * FEWEST_OF_IT >= track.cues.len();
            if !is_enough || cancelled.load(Ordering::Relaxed) {
                continue;
            }
            // Only the one that somebody reads is worth the long search.
            let fit = if index == 0 {
                align::to_cues(&track.cues, &reference.cues)
            } else {
                align::at_usual_speed(&track.cues, &reference.cues)
            };
            is_known |= fit.is_some();
            let Some(fit) = fit.filter(Fit::is_good) else {
                continue;
            };
            if reference.cues.len() > fullest.len() {
                fullest = &reference.cues;
            }
            if best
                .as_ref()
                .is_none_or(|best| fit.certainty > best.certainty)
            {
                best = Some(fit);
            }
        }
        let Some(fit) = best else {
            return if is_known {
                Inside::Strange
            } else {
                Inside::Unknown
            };
        };
        // One of them can have only a part of the film itself.
        let cover = align::cover(&align::moved(&track.cues, &fit.segments), fullest);
        let (id, segments) = (track.id.clone(), fit.segments);
        Inside::Fits(Answer { id, segments }, cover)
    };
    candidates.iter().enumerate().map(compare).collect()
}

/// The first subtitle that belongs to the ones inside the file and has the whole film. When none has, the one with the
/// most of it.
fn from_embedded(candidates: &[Candidate], compared: Vec<Inside>) -> Option<Answer> {
    let wanted = candidates.iter().zip(compared).enumerate();
    let wanted = wanted.filter(|(index, (one, _))| *index == 0 || one.track.can_replace);
    let mut best: Option<(Answer, f64)> = None;
    for (_, (_, known)) in wanted {
        let Inside::Fits(answer, cover) = known else {
            continue;
        };
        if cover >= WHOLE {
            return Some(answer);
        }
        if best.as_ref().is_none_or(|(_, most)| cover > *most) {
            best = Some((answer, cover));
        }
    }
    best.map(|(answer, _)| answer)
}

/// How much new sound is worth hearing, after so many seconds of it.
fn least(is_waiting: bool, heard: f64) -> f64 {
    match is_waiting {
        true if heard < LEAST_FIRST => LEAST_FIRST,
        true => LEAST_NEXT,
        false => LEAST_LATER,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stremio_app::subtitle_sync::{
        audio::HOP,
        talk::{
            tests::{film, hear},
            Belongs, Voices,
        },
    };

    #[test]
    fn hears_in_small_parts() {
        assert_eq!(least(true, 0.0), LEAST_FIRST);
        // Who waits gets every few seconds as soon as they are there.
        assert_eq!(least(true, 20.0), LEAST_NEXT);
        // The player holds only about 17 seconds of the heaviest films.
        assert!(least(false, 900.0) < 12.0);
    }

    fn segment(from: f64, offset: f64) -> Segment {
        Segment {
            from,
            rate: 1.0,
            offset,
        }
    }

    #[test]
    fn reads_lines_with_their_letters_and_drops_broken_ones() {
        let request = json!({ "id": 1, "url": "http://a/b", "tracks": [{ "id": "a", "cues": [[5, 6, 12], [1, 2, 0], [9, 8, 3], [-4, -2, 7], [4e10, 4e10, 7]] }] });
        let request = Request::deserialize(&request).unwrap();
        let cues = &request.tracks[0].cues;
        assert_eq!(
            cues.iter()
                .map(|cue| (cue.start, cue.length))
                .collect::<Vec<_>>(),
            [(1.0, 0), (5.0, 12)]
        );
    }

    #[test]
    fn tells_only_what_moves_a_line() {
        let is_different = |cues: &[Cue], before: &[Segment], after: &[Segment]| {
            let mut cues = cues.iter();
            cues.any(|cue| !moves(cue, before, after, SMALLEST_STEP).is_empty())
        };
        let cues = [Cue::new(10.0, 12.0), Cue::new(100.0, 102.0)];
        let before = [segment(0.0, 1.0)];
        assert!(!is_different(&cues, &before, &[segment(0.0, 1.03)]));
        assert!(is_different(&cues, &before, &[segment(0.0, 1.05)]));
        // Only the last line moves.
        assert!(is_different(
            &cues,
            &before,
            &[segment(0.0, 1.0), segment(50.0, 3.0)]
        ));
        // No line is there.
        assert!(!is_different(
            &cues,
            &before,
            &[segment(0.0, 1.0), segment(200.0, 3.0)]
        ));
        // The first line is there twice, or not any more.
        assert!(is_different(
            &cues,
            &before,
            &[segment(0.0, 1.0), segment(90.0, 85.0)]
        ));
        assert!(is_different(
            &cues,
            &before,
            &[segment(0.0, 90.0), segment(90.0, 1.0)]
        ));
    }

    #[test]
    fn what_nobody_notices_soon_waits_for_more() {
        let cues =
            (0..200).map(|index| Cue::new(f64::from(index) * 10.0, f64::from(index) * 10.0 + 2.0));
        let mut job = job(&[("a", cues.collect())]);
        let answer = |segments: &[Segment]| Answer {
            id: "a".to_owned(),
            segments: segments.to_vec(),
        };
        let far = |from: f64, offset: f64| answer(&[segment(0.0, 1.0), segment(from, offset)]);
        assert!(job.show(&answer(&[segment(0.0, 1.0)])));
        // Far away, or by too little to notice it.
        assert!(!job.show(&far(500.0, 2.0)));
        assert!(!job.show(&answer(&[segment(0.0, 1.07)])));
        assert!(!job.show(&far(600.0, 2.0)));
        assert!(job.left().is_none());
        // The viewer comes there.
        job.viewer = 550.0;
        assert_eq!(job.left(), Some(far(600.0, 2.0)));
        assert!(job.left().is_none());
        // Soon enough it is told by itself, but not when it is the old one again.
        job.viewer = 0.0;
        assert!(!job.show(&far(900.0, 2.0)));
        job.told = Instant::now().checked_sub(TOLD_JUST_NOW);
        assert_eq!(job.left(), Some(far(900.0, 2.0)));
        assert!(!job.show(&far(1000.0, 2.0)));
        assert!(!job.show(&far(900.0, 2.0)));
        job.told = Instant::now().checked_sub(TOLD_JUST_NOW);
        assert!(job.left().is_none());
        // What changes near the viewer is told at once.
        assert!(job.show(&answer(&[segment(0.0, 1.3)])));
    }

    fn job(tracks: &[(&str, Vec<Cue>)]) -> Job {
        let tracks = tracks.iter().map(|(id, cues)| Subtitle {
            id: (*id).to_owned(),
            cues: cues.clone(),
            can_replace: false,
        });
        Job::new(Request::of(tracks.collect()), Arc::default())
    }

    #[test]
    fn gives_up_a_film_that_goes_on_without_any_sound() {
        let (mut job, sound) = (job(&[("a", Vec::new())]), Sound::default());
        let mut viewer = 0.0;
        let mut watch = |job: &mut Job, seconds: f64| {
            for _ in 0..(seconds / 2.0) as usize {
                viewer += 2.0;
                job.follow(viewer, &sound);
            }
        };
        watch(&mut job, DEAF_AFTER);
        assert!(!job.is_deaf());
        // A part that was heard starts it over, and so nobody waits for nothing after a slow start.
        job.heard();
        watch(&mut job, DEAF_AFTER);
        assert!(!job.is_deaf());
        // A jump is no time in which something could be heard.
        job.follow(3000.0, &sound);
        assert!(!job.is_deaf());
        job.unheard += 10.0;
        assert!(job.is_deaf());
        job.told_no_match = true;
        job.jumped = None;
        assert!(!job.is_deaf());
    }

    fn later(cues: &[Cue], seconds: f64) -> Vec<Cue> {
        let cues = cues.iter();
        cues.map(|cue| Cue::new(cue.start + seconds, cue.end + seconds))
            .collect()
    }

    /// Where a line that is there once is shown.
    fn only(segments: &[Segment], start: f64) -> f64 {
        let shown: Vec<f64> = align::shown(segments, start).collect();
        assert_eq!(shown.len(), 1, "{:?}", segments);
        shown[0]
    }

    #[test]
    fn follows_another_subtitle_that_is_clearer() {
        let (voices, cues) = film(900.0);
        // Nobody wrote down what is said in the first minutes.
        let short: Vec<Cue> = later(&cues, 3.0)
            .into_iter()
            .filter(|cue| cue.start > 200.0)
            .collect();
        let mut job = job(&[("short", short), ("whole", later(&cues, -5.0))]);
        let answer = job.listen(&hear(&voices, 0.0, 150.0)).unwrap();
        assert_eq!(answer.id, "short");
        assert!((only(&answer.segments, 300.0) - 297.0).abs() < 0.3);
        assert!(!job.is_hopeless(&hear(&voices, 0.0, 150.0), 900.0));
    }

    #[test]
    fn follows_one_that_is_only_likely_when_another_agrees() {
        assert!(can_follow(0.996, false, true));
        assert!(!can_follow(0.98, false, true));
        assert!(can_follow(0.98, true, true));
        assert!(!can_follow(0.85, true, true));
        // Later so much was heard that one is enough.
        assert!(can_follow(0.98, false, false));
        assert!(!can_follow(0.85, true, false));
    }

    #[test]
    fn knows_a_subtitle_of_another_film_when_the_others_agree() {
        let (voices, cues) = film(900.0);
        let mut backwards: Vec<Cue> = cues
            .iter()
            .map(|cue| Cue::new(900.0 - cue.end, 900.0 - cue.start))
            .collect();
        backwards.reverse();
        let sound = hear(&voices, 0.0, 150.0);
        let mut alone = job(&[("strange", backwards.clone()), ("a", later(&cues, 2.0))]);
        assert_eq!(alone.listen(&sound), None);
        // A few lines fit nowhere by bad luck too, but not so many.
        assert!(alone.is_hopeless(&sound, 900.0) && alone.is_hopeless(&sound, 0.0));
        let little = hear(&voices, 0.0, 20.0);
        let mut alone = job(&[("strange", backwards.clone()), ("a", later(&cues, 2.0))]);
        assert_eq!(alone.listen(&little), None);
        assert!(!alone.is_hopeless(&little, 900.0));
        // Nothing is left to hear in a short video.
        assert!(alone.is_hopeless(&little, 21.0));
        let tracks = [
            ("strange", backwards.clone()),
            ("a", later(&cues, 2.0)),
            ("b", later(&cues, -7.0)),
            ("strange too", later(&backwards, 1.0)),
        ];
        let mut job = job(&tracks);
        assert_eq!(job.listen(&sound), None);
        assert!(job.is_hopeless(&sound, 900.0));
        let others: Vec<_> = job.others.iter().map(|one| one.id.as_str()).collect();
        assert_eq!(others, ["a", "b"]);
        assert!((only(&job.others[1].segments, 100.0) - 107.0).abs() < 0.3);
    }

    /// Only every third line, as somebody writes who leaves out what is easy to understand.
    fn incomplete(cues: &[Cue]) -> Vec<Cue> {
        cues.iter().step_by(3).copied().collect()
    }

    fn replaceable(tracks: &[(&str, Vec<Cue>)]) -> Job {
        let mut job = job(tracks);
        let others = job.candidates.iter_mut().skip(1);
        others.for_each(|other| other.track.can_replace = true);
        job
    }

    #[test]
    fn gives_the_viewer_the_subtitle_that_fits_best() {
        let (voices, cues) = film(900.0);
        let tracks = [
            ("incomplete", incomplete(&cues)),
            ("whole", later(&cues, -5.0)),
            ("incomplete too", later(&incomplete(&cues), 2.0)),
        ];
        let sound = hear(&voices, 0.0, 200.0);
        // The viewer chose the first one.
        assert_eq!(job(&tracks).listen(&sound).unwrap().id, "incomplete");
        let mut job = replaceable(&tracks);
        job.answer = job.listen(&sound);
        let answer = job.answer.clone().unwrap();
        assert_eq!(answer.id, "whole");
        assert!((only(&answer.segments, 100.0) - 105.0).abs() < 0.3);
        // It stays from now on.
        let answer = job.listen(&hear(&voices, 0.0, 230.0)).unwrap();
        assert_eq!((answer.id.as_str(), job.candidates.len()), ("whole", 1));
        // So much can be there at once that the choice is over already, but nobody reads anything yet.
        let sound = hear(&voices, 0.0, 300.0);
        assert_eq!(replaceable(&tracks).listen(&sound).unwrap().id, "whole");
        // The first one could not be read.
        let mut job = replaceable(&[("empty", Vec::new()), ("whole", cues)]);
        assert_eq!(job.listen(&sound).unwrap().id, "whole");
    }

    #[test]
    fn keeps_what_somebody_reads_when_the_choice_is_over() {
        let (voices, cues) = film(900.0);
        // The last lines are missing, and that shows late.
        let start = cues.iter().filter(|cue| cue.start < 200.0);
        let start = start.copied().collect();
        let mut job = replaceable(&[("start", start), ("whole", later(&cues, -3.0))]);
        job.answer = job.listen(&hear(&voices, 0.0, 200.0));
        assert_eq!(job.answer.as_ref().unwrap().id, "start");
        let answer = job.listen(&hear(&voices, 0.0, 300.0)).unwrap();
        assert_eq!(answer.id, "start");
    }

    #[test]
    fn changes_a_subtitle_that_somebody_reads_only_when_it_is_surer() {
        let (voices, cues) = film(900.0);
        // Only a few lines are missing, so it takes a while until that is sure.
        let numbers = 0..cues.len();
        let almost = numbers.filter(|number| number % 6 != 2);
        let almost = almost.map(|number| cues[number]).collect();
        let tracks = [("almost", almost), ("whole", cues)];
        let changes_after = |answered: bool| {
            let mut until = 10..240;
            until.find(|until| {
                let mut job = replaceable(&tracks);
                job.request.answered = answered;
                let answer = job.listen(&hear(&voices, 0.0, f64::from(*until)));
                answer.is_some_and(|answer| answer.id == "whole")
            })
        };
        let (first, later) = (changes_after(false).unwrap(), changes_after(true).unwrap());
        assert!(first < later, "{} {}", first, later);
    }

    #[test]
    fn a_subtitle_that_may_fit_by_luck_does_not_take_the_place_at_once() {
        let cues = film(900.0).1;
        let timing = |chance, fits| {
            Some(Timing {
                segments: vec![segment(0.0, 0.0)],
                chances: vec![(0.0, chance)],
                fits,
                seen: 0.0,
                belongs: Belongs::SURE,
            })
        };
        let rivalled = |chance| {
            let mut job = replaceable(&[("a", cues.clone()), ("b", cues.clone())]);
            job.candidates[0].timing = timing(0.5, 0.0);
            job.candidates[1].timing = timing(chance, LEAD_FIRST + 1.0);
            job.replace(true);
            job
        };
        let first = |job: &Job| job.candidates[0].track.id.clone();
        assert_eq!(first(&rivalled(CERTAIN)), "b");
        let mut lucky = rivalled(LIKELY);
        assert_eq!(first(&lucky), "a");
        // More sound shows that it was luck.
        lucky.candidates[1].timing = timing(LIKELY, 0.0);
        lucky.replace(true);
        assert!(lucky.rival.is_none() && first(&lucky) == "a");
        // It stays the better one, and then it does not wait twice.
        let mut better = rivalled(LIKELY);
        let longer = HOLD_BACK + Duration::from_millis(100);
        let rival = better.rival.as_mut().unwrap();
        rival.since = rival.since.checked_sub(longer).unwrap();
        assert!(better.is_rivalled());
        better.replace(true);
        assert!(first(&better) == "b" && better.rival.is_none());
        let answer = Answer {
            id: "b".to_owned(),
            segments: vec![segment(0.0, 0.0)],
        };
        assert!(better.is_steady(&answer, &Sound::default()));
        // One that moves is no surer than a new one.
        let mut moves = rivalled(LIKELY);
        let rival = moves.rival.as_mut().unwrap();
        rival.since = rival.since.checked_sub(longer).unwrap();
        moves.candidates[1].timing.as_mut().unwrap().segments = vec![segment(0.0, 3.0)];
        moves.replace(true);
        assert!(first(&moves) == "a" && !moves.rival.unwrap().waited());
    }

    #[test]
    fn who_did_not_accept_the_inside_of_the_file_still_needs_the_voices() {
        let cues = film(900.0).1;
        let video = video(Ok(Contents::default()));
        for (refused, goal) in [(true, Some(Goal::Timing)), (false, None)] {
            let mut job = with_inside(&cues, 0.0, refused);
            // Nobody waits any more.
            job.told_deaf = true;
            assert_eq!(job.goal(&video, false), goal);
        }
    }

    #[test]
    fn follows_a_film_that_cannot_be_heard_in_what_the_player_holds() {
        let (voices, cues) = film(900.0);
        let video = video(Ok(Contents::default()));
        let mut job = job(&[("a", cues)]);
        assert_eq!(job.goal(&video, true), Some(Goal::Timing));
        job.answer = job.listen(&hear(&voices, 0.0, 200.0));
        assert!(job.answer.is_some());
        // The player's own sound tells every later step.
        assert_eq!(job.goal(&video, true), None);
        assert_eq!(job.goal(&video, false), Some(Goal::Follow));
        // There is a new place now and then, as long as nothing is on its way.
        job.has_to_plan = false;
        assert!(job.plans(Goal::Follow, true) && !job.plans(Goal::Follow, true));
        job.viewer += FOLLOW_AGAIN;
        assert!(!job.plans(Goal::Follow, false) && job.plans(Goal::Follow, true));
        // Who waits and heard all places in vain gets others.
        assert!(job.plans(Goal::Timing, true) && !job.plans(Goal::Timing, true));
        job.viewer += PLAN_AGAIN;
        assert!(job.plans(Goal::Timing, true));
    }

    #[test]
    fn more_subtitles_do_not_start_the_search_over() {
        let (voices, cues) = film(900.0);
        let tracks = |ids: &[&str]| -> Vec<Subtitle> {
            let track = |id: &&str| Subtitle {
                id: (*id).to_owned(),
                cues: cues.clone(),
                can_replace: false,
            };
            ids.iter().map(track).collect()
        };
        let helped = |ids: &[&str]| Request {
            id: 2,
            helped: true,
            ..Request::of(tracks(ids))
        };
        let mut engine = Engine::new(None);
        engine.start(Request::of(tracks(&["a"])), Arc::default());
        engine
            .job
            .as_mut()
            .unwrap()
            .listen(&hear(&voices, 0.0, 60.0));
        engine.start(helped(&["a", "b", "a"]), Arc::default());
        let job = engine.job.as_ref().unwrap();
        assert!(job.candidates[0].timing.is_some() && job.is_new && job.request.id == 2);
        assert_eq!(job.candidates.len(), 2);
        // Another subtitle, or somebody who asks once more, is another search.
        for request in [helped(&["b", "a"]), Request::of(tracks(&["a"]))] {
            engine.start(request, Arc::default());
            assert!(engine.job.as_ref().unwrap().candidates[0].timing.is_none());
        }
    }

    #[test]
    fn a_subtitle_that_joins_is_compared_when_it_can_take_the_place_of_the_first() {
        let joined = |can_replace: bool| {
            let mut job = with_inside(&film(300.0).1, 0.0, false);
            job.knows_inside = true;
            let first = job.candidates[0].track.id.clone();
            let track = |id: &str, can_replace| Subtitle {
                id: id.to_owned(),
                cues: film(300.0).1,
                can_replace,
            };
            let tracks = vec![track(&first, false), track("b", can_replace)];
            job.join(Request::of(tracks), Arc::default());
            job
        };
        assert!(joined(false).knows_inside);
        assert!(!joined(true).knows_inside && joined(true).inside.is_some());
    }

    #[test]
    fn hears_a_film_before_a_subtitle_is_chosen() {
        let mut early = job(&[]);
        early.heard();
        assert!(early.hears(0.0) && early.hears(40.0));
        let mut chosen = job(&[("a", film(60.0).1)]);
        chosen.heard();
        assert!(chosen.hears(0.0) && !chosen.hears(40.0));
        chosen.is_new = false;
        assert!(chosen.hears(40.0));
    }

    #[test]
    fn something_that_goes_wrong_is_tried_again_and_told_once() {
        let error = anyhow::anyhow!("the player shows another video");
        let mut waits = job(&[("a", film(60.0).1)]);
        let told = (0..20).filter(|_| waits.fail(&error)).count();
        assert!(told == 1 && !waits.is_done && waits.rests.is_some());
        // Who reads a timing already hears nothing of it.
        let mut reads = job(&[("a", film(60.0).1)]);
        reads.show(&Answer {
            id: "a".to_owned(),
            segments: vec![segment(0.0, 0.0)],
        });
        assert!(!(0..20).any(|_| reads.fail(&error)));
    }

    #[test]
    fn a_saved_timing_stays_where_nothing_else_is_heard() {
        let (voices, cues) = film(900.0);
        // The second half is for another release.
        let moved = |cue: &Cue| {
            if cue.start < 400.0 {
                *cue
            } else {
                Cue::new(cue.start - 4.0, cue.end - 4.0)
            }
        };
        let saved = |second: f64| Request {
            answered: true,
            shown: vec![segment(0.0, 0.0), segment(400.0, second)],
            ..Request::of(vec![Subtitle {
                id: "a".to_owned(),
                cues: cues.iter().map(moved).collect(),
                can_replace: false,
            }])
        };
        let mut job = Job::new(saved(4.0), Arc::default());
        assert!(!job.is_waiting() && !job.is_deaf());
        // The first minutes say nothing about the rest, and nothing moves.
        let answer = job.answer(&hear(&voices, 0.0, 60.0)).unwrap();
        assert!((only(&answer.segments, 600.0) - 604.0).abs() < 0.3);
        assert!(!job.show(&answer));
        // What was saved can be wrong too.
        let mut job = Job::new(saved(0.0), Arc::default());
        job.viewer = 500.0;
        let answer = job.answer(&hear(&voices, 0.0, 700.0)).unwrap();
        assert!(job.show(&answer));
        assert!((only(&answer.segments, 600.0) - 604.0).abs() < 0.3);
    }

    #[test]
    fn a_saved_step_stays_in_its_place_while_the_film_goes_over_it() {
        // Somebody talks right before the step, and then nobody for a while, so the voices cannot tell where it is before
        // that is over.
        let (mut voices, mut cues) = film(900.0);
        cues.retain(|cue| cue.end < 600.0 || cue.start > 620.0);
        let last = Cue::new(600.5, 603.5);
        cues.insert(cues.partition_point(|cue| cue.start < 600.0), last);
        for (from, to, score) in [(599.0, 620.0, 0.05), (last.start, 602.75, 0.95)] {
            let part = (from / HOP) as usize..(to / HOP) as usize;
            voices.scores[part].fill(score);
        }
        for step in [605.0, 612.0, 618.0] {
            let moved = |cue: &Cue| {
                let late = if cue.start < step { -1.0 } else { 0.8 };
                Cue::new(cue.start - late, cue.end - late)
            };
            let request = Request {
                answered: true,
                shown: vec![segment(0.0, -1.0), segment(step, 0.8)],
                ..Request::of(vec![Subtitle {
                    id: "a".to_owned(),
                    cues: cues.iter().map(moved).collect(),
                    can_replace: false,
                }])
            };
            let mut job = Job::new(request, Arc::default());
            // The parts far ahead were heard first, and they are all behind the step.
            let mut sound = hear(&voices, 690.0, 810.0);
            for second in 0..16 {
                let heard = 585.0 + 3.0 * f64::from(second);
                job.viewer = (heard - 20.0).max(585.0);
                let more = (heard / HOP) as usize..((heard + 3.0) / HOP) as usize;
                sound.add(&Voices {
                    start: heard,
                    scores: voices.scores[more].to_vec(),
                });
                let Some(answer) = job.answer(&sound) else {
                    continue;
                };
                // What is on screen, what comes, and what a jump of ten seconds shows again.
                let from = job.viewer - 10.0;
                for cue in cues.iter().filter(|cue| (from..800.0).contains(&cue.start)) {
                    let line = moved(cue).start;
                    let shown = align::shown(&answer.segments, line);
                    let wrong = shown.map(|at| (at - cue.start).abs()).fold(9.0, f64::min);
                    assert!(wrong < 0.3, "{} {} {:?}", heard, cue.start, answer.segments);
                }
                job.show(&answer);
            }
        }
    }

    #[test]
    fn follows_a_step_in_the_inside_of_the_file() {
        let (voices, cues) = film(1500.0);
        let mut job = with_inside(&cues, 0.0, false);
        // The second half of the file was made for another release.
        let inside = job.inside.as_mut().unwrap();
        inside.segments.push(segment(800.0, 2.5));
        let answer = job.answer(&hear(&voices, 0.0, 1400.0)).unwrap();
        for cue in cues.iter().filter(|cue| cue.start < 1400.0) {
            let shown = align::shown(&answer.segments, cue.start);
            let wrong = shown.map(|at| (at - cue.start).abs()).fold(9.0, f64::min);
            assert!(
                wrong < 0.3 || (760.0..840.0).contains(&cue.start),
                "{}",
                cue.start
            );
        }
    }

    #[test]
    fn keeps_a_saved_step_that_the_inside_of_the_file_does_not_know() {
        let (voices, cues) = film(1500.0);
        // Both the subtitle and the inside of the file are late from 800 seconds on.
        let lines = |cue: &Cue| {
            if cue.start < 800.0 {
                *cue
            } else {
                Cue::new(cue.start - 0.8, cue.end - 0.8)
            }
        };
        let lines: Vec<Cue> = cues.iter().map(lines).collect();
        let opened = |second: f64, whole: f64| {
            let mut job = with_inside(&lines, 0.0, false);
            job.earlier = Some(Answer {
                id: job.candidates[0].track.id.clone(),
                segments: vec![segment(0.0, whole), segment(800.0, second)],
            });
            job
        };
        let at = |answer: &Answer, time: f64| only(&answer.segments, time);
        // The first minute says nothing about it.
        let answer = opened(0.8, 0.0).answer(&hear(&voices, 0.0, 60.0)).unwrap();
        assert!((at(&answer, 300.0) - 300.0).abs() < 0.3);
        assert!((at(&answer, 1200.0) - 1200.8).abs() < 0.3);
        // A wrong one goes when the voices are heard there.
        let answer = opened(4.0, 0.0)
            .answer(&hear(&voices, 0.0, 1400.0))
            .unwrap();
        assert!((at(&answer, 1200.0) - 1200.8).abs() < 0.3);
        // One that was not made of the inside of the file is worth nothing beside it.
        let answer = opened(9.0, 7.0).answer(&hear(&voices, 0.0, 60.0)).unwrap();
        assert!((at(&answer, 1200.0) - 1200.0).abs() < 0.3);
    }

    #[test]
    fn a_saved_timing_never_takes_away_a_cut_that_the_inside_of_the_file_knows() {
        let steps = |earlier: &[Segment], inside: &[Segment]| {
            let mut job = job(&[("a", film(1500.0).1)]);
            let answer = |segments: &[Segment]| Answer {
                id: job.candidates[0].track.id.clone(),
                segments: segments.to_vec(),
            };
            let (earlier, inside) = (answer(earlier), answer(inside));
            job.earlier = Some(earlier);
            job.steps_before(&inside)
        };
        let whole = segment(0.0, 0.0);
        // The time before heard only the beginning, so it knew nothing of the cut.
        for cut in [60.0, 1.2] {
            assert_eq!(steps(&[whole], &[whole, segment(750.0, cut)]), []);
        }
        // Also when it is the end that it heard.
        assert_eq!(
            steps(&[segment(0.0, 12.0)], &[whole, segment(750.0, 12.0)]),
            []
        );
        let near = [whole, segment(760.0, 0.6)];
        assert_eq!(steps(&near, &[whole, segment(750.0, 12.0)]), []);
        let two = [whole, segment(750.0, 12.0), segment(800.0, 3.0)];
        assert_eq!(steps(&[whole], &two), []);
        assert_eq!(steps(&[whole, segment(760.0, 0.1)], &two), []);
        assert_eq!(steps(&two, &two), []);
        // Both know it, at another place and in other parts.
        let twice = [whole, segment(740.0, 6.0), segment(765.0, 12.0)];
        assert_eq!(steps(&twice, &[whole, segment(750.0, 12.0)]), []);
        // A step that only the voices heard stays beside it.
        let more = [whole, segment(740.0, 12.0), segment(1100.0, 12.8)];
        let found = steps(&more, &[whole, segment(750.0, 12.0)]);
        assert!(
            matches!(found[..], [(from, later)] if from == 1100.0 && (later - 0.8).abs() < 1e-6)
        );
        // So does the way back, also when it does not come back all the way.
        let back = [whole, segment(600.0, 0.9), segment(900.0, 0.4)];
        assert_eq!(steps(&back, &[whole]), [(600.0, 0.9), (900.0, 0.4)]);
        // Nothing that the voices found is this short.
        let short = [whole, segment(600.0, 3.0), segment(660.0, 0.0)];
        assert_eq!(steps(&short, &[whole]), []);
        let hole = [
            whole,
            segment(600.0, 0.8),
            segment(900.0, 0.0),
            segment(950.0, 0.8),
        ];
        assert_eq!(
            steps(&hole, &[whole]),
            [(600.0, 0.8), (900.0, 0.0), (950.0, 0.8)]
        );
        // Only the beginning was moved, and the rest stays where both have it. The last part can be short.
        let opening = [segment(0.0, 4.0), segment(300.0, 0.0)];
        assert_eq!(steps(&opening, &[whole]), [(0.0, 4.0), (300.0, 0.0)]);
        let ending = [whole, segment(300.0, 4.0), segment(1440.0, 0.0)];
        assert_eq!(steps(&ending, &[whole]), [(300.0, 4.0), (1440.0, 0.0)]);
        // One that ends at the cut is over there.
        let until_cut = [whole, segment(300.0, 4.0), segment(750.0, 12.0)];
        assert_eq!(
            steps(&until_cut, &[whole, segment(750.0, 12.0)]),
            [(300.0, 4.0), (750.0, 0.0)]
        );
        // A small border of the inside of the file right behind it changes nothing.
        let later = [whole, segment(900.0, 0.8)];
        assert_eq!(
            steps(&later, &[whole, segment(930.0, 0.02)]),
            [(900.0, 0.8)]
        );
        // The voices look no further than half a minute, so they could not take this one back.
        assert_eq!(steps(&[whole, segment(750.0, 45.0)], &[whole]), []);
    }

    #[test]
    fn a_line_comes_where_the_file_or_the_saved_timing_has_it_and_nowhere_else() {
        let mut job = job(&[("a", film(1500.0).1)]);
        let mut seed: u64 = 1;
        let mut any = |count: u64| {
            seed = seed
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (seed >> 33) % count
        };
        let mut taken = 0;
        for _ in 0..4000 {
            let mut timing = |near: &[Segment]| {
                let mut segments = vec![segment(0.0, any(4) as f64 * 0.7)];
                for _ in 0..any(4) {
                    let from = match near.get(any(6) as usize) {
                        Some(one) => one.from + any(80) as f64 - 40.0,
                        None => any(1450) as f64,
                    };
                    segments.push(segment(from.max(1.0), any(25) as f64 - 12.0));
                }
                segments.sort_by(|one, other| one.from.total_cmp(&other.from));
                segments
            };
            let inside = timing(&[]);
            let answer = |segments: Vec<Segment>| Answer {
                id: "a".into(),
                segments,
            };
            let (earlier, inside) = (answer(timing(&inside)), answer(inside));
            job.earlier = Some(earlier.clone());
            let steps = job.steps_before(&inside);
            taken += usize::from(!steps.is_empty());
            let stepped = inside.with_steps(&steps);
            for time in (0..1500).map(f64::from) {
                let is_at =
                    |one: &Answer| (one.line_at(time) - stepped.line_at(time)).abs() < 0.5 + 1e-6;
                assert!(
                    is_at(&inside) || is_at(&earlier),
                    "at {}: {:?} {:?} {:?}",
                    time,
                    inside,
                    earlier,
                    steps
                );
            }
        }
        assert!(taken > 100, "{}", taken);
    }

    #[test]
    fn a_saved_step_stays_as_big_as_it_is_at_another_speed() {
        let at = |from: f64, offset: f64, rate: f64| Segment { from, rate, offset };
        let mut job = job(&[("a", film(1500.0).1)]);
        let answer = |segments: Vec<Segment>| Answer {
            id: "a".into(),
            segments,
        };
        let inside = answer(vec![at(0.0, 0.0, 0.96)]);
        job.earlier = Some(answer(vec![at(0.0, 0.0, 0.96), at(900.0, 12.0, 0.96)]));
        assert_eq!(job.candidates[0].track.id, inside.id);
        assert_eq!(job.steps_before(&inside), [(900.0, 12.0)]);
        // A part with a speed of its own does not take the rest away.
        let part = at(1300.0, -50.0, 1.0);
        let inside = answer(vec![at(0.0, 0.0, 0.96), part]);
        job.earlier = Some(answer(vec![at(0.0, 0.0, 0.96), at(700.0, 0.8, 0.96), part]));
        assert_eq!(job.steps_before(&inside), [(700.0, 0.8), (1300.0, 0.0)]);
    }

    #[test]
    fn a_line_between_two_parts_moves_too() {
        // On screen it goes from 60.7 to 59.1 seconds, although neither timing has a place for it.
        let line = Cue::new(60.7, 62.0);
        let timing = |border: f64| [segment(0.0, 0.0), segment(border, -1.6)];
        assert_eq!(align::shown(&timing(60.0), 60.7).count(), 0);
        assert_eq!(align::on_screen(&timing(60.0), 60.7), [60.7]);
        assert_eq!(moves(&line, &timing(60.0), &timing(59.8), 0.1).len(), 2);
        // A scene that the video does not have takes its lines with it.
        assert!(align::on_screen(&[segment(0.0, 0.0), segment(60.0, -5.0)], 60.7).is_empty());
    }

    #[test]
    fn plans_again_when_the_player_cannot_be_heard_any_more() {
        let mut job = job(&[("a", film(900.0).1)]);
        for (is_heard, has_to_plan) in
            [(false, false), (true, false), (false, true), (false, false)]
        {
            job.has_to_plan = false;
            job.leave_to_player(is_heard);
            assert_eq!(job.has_to_plan, has_to_plan);
        }
    }

    #[test]
    fn keeps_the_first_subtitle_when_no_other_is_clearly_better() {
        let (voices, cues) = film(900.0);
        let tracks = [("a", cues.clone()), ("b", later(&cues, 3.0))];
        let mut job = replaceable(&tracks);
        assert_eq!(job.listen(&hear(&voices, 0.0, 200.0)).unwrap().id, "a");
        assert_eq!(job.candidates.len(), 2);
        // Nobody changes what the viewer reads for a while already.
        assert_eq!(job.listen(&hear(&voices, 0.0, 270.0)).unwrap().id, "a");
        assert_eq!(job.candidates.len(), 1);
    }

    #[test]
    fn compares_the_others_with_the_inside_of_the_file_too() {
        let (_, cues) = film(900.0);
        let mut backwards: Vec<Cue> = cues
            .iter()
            .map(|cue| Cue::new(900.0 - cue.end, 900.0 - cue.start))
            .collect();
        backwards.reverse();
        let inside = [Track {
            language: "eng".to_owned(),
            text: true,
            cues: cues.clone(),
        }];
        let tracks = [("strange", backwards), ("right", later(&cues, 4.0))];
        let answer = |job: &Job| {
            from_embedded(
                &job.candidates,
                compare(&inside, &job.candidates, &AtomicBool::new(false)),
            )
        };
        assert_eq!(answer(&job(&tracks)), None);
        assert_eq!(answer(&replaceable(&tracks)).unwrap().id, "right");
    }

    #[test]
    fn prefers_the_whole_film_to_a_part_of_it() {
        let (_, cues) = film(3000.0);
        let inside = [Track {
            language: "eng".to_owned(),
            text: true,
            cues: cues.clone(),
        }];
        let half = cues[..cues.len() / 2].to_vec();
        let answer = |job: &Job| {
            from_embedded(
                &job.candidates,
                compare(&inside, &job.candidates, &AtomicBool::new(false)),
            )
        };
        let tracks = [("half", half.clone()), ("whole", later(&cues, 4.0))];
        assert_eq!(answer(&replaceable(&tracks)).unwrap().id, "whole");
        // Somebody chose this one.
        assert_eq!(answer(&job(&tracks)).unwrap().id, "half");
        // The first of two whole ones stays, and a part is better than nothing.
        let tracks = [("a", cues.clone()), ("b", later(&cues, 4.0))];
        assert_eq!(answer(&replaceable(&tracks)).unwrap().id, "a");
        let tracks = [("less", cues[..cues.len() / 3].to_vec()), ("half", half)];
        assert_eq!(answer(&replaceable(&tracks)).unwrap().id, "half");
    }

    #[test]
    fn tells_how_every_subtitle_fits_and_only_once() {
        let (voices, cues) = film(3000.0);
        let inside = [Track {
            language: "eng".to_owned(),
            text: true,
            cues: cues.clone(),
        }];
        let strange: Vec<Cue> = (0..900)
            .map(|number| f64::from(number) * 3.3 + f64::from(number * number % 17) * 0.11)
            .map(|start| Cue::new(start, start + 1.0))
            .collect();
        let half = cues[..cues.len() / 2].to_vec();
        let mut job = replaceable(&[("a", cues), ("half", half), ("strange", strange.clone())]);
        let told = std::cell::RefCell::new(Vec::new());
        let send = |name: &str, said: Value| told.borrow_mut().push((name.to_owned(), said));
        job.compared(&compare(&inside, &job.candidates, &AtomicBool::new(false)));
        job.tell_fits(&send);
        job.tell_fits(&send);
        let told = told.into_inner();
        assert_eq!(told.len(), 1);
        assert_eq!(told[0].0, FITS);
        let fits = &told[0].1["fits"];
        assert!(fits["a"].as_f64().unwrap() > 0.95, "{}", fits);
        assert!(
            (0.4..0.6).contains(&fits["half"].as_f64().unwrap()),
            "{}",
            fits
        );
        assert_eq!(fits["strange"], 0.0);

        // What could not be compared is not known, and the voices know better about a strange one.
        let few = later(&inside[0].cues[..8], 0.0);
        let mut job = replaceable(&[("a", inside[0].cues.clone()), ("few", few)]);
        job.compared(&compare(&inside, &job.candidates, &AtomicBool::new(false)));
        assert!(!job.fits.contains_key("few"));
        job.fits.insert("a".to_owned(), 0.0);
        job.listen(&hear(&voices, 0.0, 200.0)).unwrap();
        assert_eq!(job.fits["a"], 1.0);

        // With only strange ones the inside of the file is the odd one, and the voices speak for themselves.
        let mut job = replaceable(&[("strange", strange)]);
        job.compared(&compare(&inside, &job.candidates, &AtomicBool::new(false)));
        assert!(job.fits.is_empty());
        let mut job = replaceable(&[("a", inside[0].cues.clone())]);
        job.listen(&hear(&voices, 0.0, 200.0)).unwrap();
        assert_eq!(job.fits["a"], 1.0);
    }

    #[test]
    fn keeps_the_last_step_when_one_part_of_many_moves() {
        assert_eq!(
            moved_together(vec![0.01, 0.0, 0.02, 0.0, 0.01, 0.4]),
            Some(0.01)
        );
        // All of it went somewhere else, or half of it did.
        assert_eq!(moved_together(vec![0.4; 6]), None);
        assert_eq!(moved_together(vec![0.0, 0.0, 0.0, 0.15, 0.15, 0.15]), None);
        assert_eq!(moved_together(Vec::new()), None);
    }

    #[test]
    fn brings_no_step_to_a_part_that_has_it_already() {
        let sound = hear(&film(900.0).0, 0.0, 900.0);
        let answer = |segments: Vec<Segment>| Answer {
            id: "a".to_owned(),
            segments,
        };
        // Most parts stay as they were, and only the first one, or only the last one, found the better place itself.
        let step = |viewer: f64, segments: Vec<Segment>| {
            let mut job = job(&[("a", Vec::new())]);
            job.viewer = viewer;
            job.step = Some((answer(vec![segment(0.0, 0.2)]), -0.18));
            let before = segments[0].offset;
            job.finished(answer(segments), &sound).segments[0].offset - before
        };
        let first = || vec![segment(0.0, 0.0), segment(200.0, 0.2)];
        assert_eq!(step(100.0, first()), 0.0);
        assert!((step(500.0, first()) + 0.18).abs() < 1e-6);
    }

    #[test]
    fn does_not_take_what_was_heard_before_for_silence() {
        let (voices, cues) = film(900.0);
        let mut job = job(&[("a", cues)]);
        let sound = hear(&voices, 0.0, 300.0);
        (1..=140).for_each(|second| job.follow(f64::from(second), &sound));
        assert!(!job.is_deaf());
        // Here nothing can be heard.
        (300..=440).for_each(|second| job.follow(f64::from(second), &sound));
        assert!(job.is_deaf());
    }

    fn inside(cues: Vec<Cue>) -> Track {
        Track {
            language: "eng".to_owned(),
            text: true,
            cues,
        }
    }

    #[test]
    fn learns_nothing_from_a_few_lines_inside_the_file() {
        // Every episode starts with the same song.
        let song = || (0..12).map(|line| f64::from(line) * 5.0);
        let line = |start: f64| Cue::new(start, start + 2.0);
        let rest = (0..400).map(|number| 90.0 + f64::from(number) * 4.7);
        let episode: Vec<Cue> = song().chain(rest).map(line).collect();
        let jobs = job(&[("other episode", episode)]);
        let few = [inside(song().map(line).collect())];
        let compared = compare(&few, &jobs.candidates, &AtomicBool::new(false));
        assert!(matches!(compared[..], [Inside::Unknown]), "{:?}", compared);
        assert_eq!(from_embedded(&jobs.candidates, compared), None);
    }

    #[test]
    fn measures_a_subtitle_with_the_fullest_one_inside_the_file() {
        let (_, cues) = film(3000.0);
        let half = cues[..cues.len() / 2].to_vec();
        let jobs = job(&[("half", half.clone())]);
        for tracks in [[cues.clone(), half.clone()], [half, cues]] {
            let tracks = tracks.map(inside);
            let compared = compare(&tracks, &jobs.candidates, &AtomicBool::new(false));
            let [Inside::Fits(_, cover)] = compared[..] else {
                panic!("{:?}", compared);
            };
            assert!((0.4..0.6).contains(&cover), "{}", cover);
        }
        // Nobody waits for it any more.
        let tracks = [inside(film(3000.0).1)];
        let compared = compare(&tracks, &jobs.candidates, &AtomicBool::new(true));
        assert!(matches!(compared[..], [Inside::Unknown]));
    }

    /// A job whose file holds the lines `wrong` seconds later than people talk.
    fn with_inside(cues: &[Cue], wrong: f64, refused: bool) -> Job {
        let mut job = job(&[("a", cues.to_vec())]);
        job.request.refused = refused;
        job.inside = Some(Answer {
            id: "a".to_owned(),
            segments: vec![segment(0.0, wrong)],
        });
        job
    }

    fn offset(answer: Option<Answer>) -> f64 {
        answer.unwrap().segments[0].offset
    }

    #[test]
    fn gives_the_same_answer_again_to_who_did_not_accept_a_right_one() {
        let (voices, cues) = film(900.0);
        for wrong in [0.0, 0.1, -0.15] {
            let first = with_inside(&cues, wrong, false).answer(&hear(&voices, 0.0, 20.0));
            let again = with_inside(&cues, wrong, true).answer(&hear(&voices, 0.0, 200.0));
            assert_eq!(offset(first), wrong);
            assert_eq!(offset(again), wrong);
        }
    }

    #[test]
    fn corrects_the_inside_of_the_file_with_the_voices() {
        let (voices, cues) = film(900.0);
        for wrong in [0.7, -0.6] {
            let mut job = with_inside(&cues, wrong, false);
            assert_eq!(offset(job.answer(&Sound::default())), wrong);
            let right = offset(job.answer(&hear(&voices, 0.0, 600.0)));
            assert!(right.abs() < 0.25, "{}: {}", wrong, right);
            // It is the same one that the voices find alone.
            let alone = offset(
                super::tests::job(&[("a", cues.clone())]).answer(&hear(&voices, 0.0, 600.0)),
            );
            assert!((right - alone).abs() < 0.15, "{} {}", right, alone);
        }
    }

    #[test]
    fn brings_the_lines_of_a_file_that_is_a_little_early_to_the_talk() {
        let (voices, cues) = film(900.0);
        // The voices alone leave a difference of this size as it is.
        let mut job = with_inside(&cues, -0.2, false);
        assert_eq!(offset(job.answer(&hear(&voices, 0.0, 30.0))), -0.2);
        let first = offset(job.answer(&hear(&voices, 0.0, 400.0)));
        assert!((first + 0.1).abs() < 0.03, "{}", first);
        // More sound tells it a little better, and nobody sees the lines move for that. Nor when the answer moves a
        // little itself, again and again.
        for wrong in [-0.2, -0.16, -0.12, -0.2] {
            job.inside = with_inside(&cues, wrong, false).inside;
            let later = offset(job.answer(&hear(&voices, 0.0, 900.0)));
            assert!((later - first).abs() < 1e-6, "{}: {}", wrong, later);
        }
        // An answer that has the step in one of its parts already doesn't get it there again.
        let mut cut = with_inside(&cues, -0.2, false).inside.unwrap();
        cut.segments.push(segment(450.0, -0.1));
        job.inside = Some(cut);
        let answer = job.answer(&Sound::default()).unwrap();
        assert_eq!(answer.segments[1].offset, -0.1);
        // Another answer has a step of its own.
        job.inside = with_inside(&cues, 0.05, false).inside;
        assert_eq!(offset(job.answer(&hear(&voices, 0.0, 900.0))), 0.05);
    }

    #[test]
    fn believes_the_voices_when_the_inside_belongs_to_something_else() {
        let (voices, cues) = film(900.0);
        let sound = hear(&voices, 0.0, 200.0);
        let answer = offset(with_inside(&cues, 9.0, true).answer(&sound));
        assert!(answer.abs() < 0.25, "{}", answer);
        // Where nobody talks, the inside of the file is all there is.
        let quiet = Voices {
            start: 0.0,
            scores: vec![0.05; (200.0 / HOP) as usize],
        };
        let mut sound = Sound::default();
        sound.add(&quiet);
        assert_eq!(offset(with_inside(&cues, 0.4, true).answer(&sound)), 0.4);
        // A jump changes nothing about it, so nobody waits.
        let mut job = with_inside(&cues, 0.0, false);
        job.answer = job.answer(&sound);
        job.follow(600.0, &sound);
        assert!(!job.is_waiting());
    }

    #[test]
    fn hurries_after_a_jump_to_a_part_that_was_not_heard() {
        let (voices, cues) = film(900.0);
        let mut job = job(&[("a", cues)]);
        let mut sound = hear(&voices, 0.0, 200.0);
        job.answer = job.listen(&sound);
        assert!(job.answer.is_some() && !job.is_waiting());
        // The film goes on, and somebody goes back a little.
        for viewer in [5.0, 9.0, 9.0, 2.0, 150.0] {
            job.follow(viewer, &sound);
            assert!(!job.is_waiting(), "{}", viewer);
        }
        job.follow(600.0, &sound);
        assert!(job.is_waiting());
        job.listen(&sound);
        assert!(job.is_waiting());
        sound.add(&Voices {
            start: 600.0,
            scores: voices.scores[(600.0 / HOP) as usize..(700.0 / HOP) as usize].to_vec(),
        });
        job.follow(601.0, &sound);
        job.listen(&sound);
        assert!(!job.is_waiting());
    }

    #[test]
    fn hurries_until_the_new_part_is_clear() {
        let (voices, cues) = film(900.0);
        // The subtitle is for a version that has 25 seconds less after the first minutes.
        let earlier = |cue: &Cue| Cue::new(cue.start - 25.0, cue.end - 25.0);
        let start = cues.iter().filter(|cue| cue.end < 300.0).copied();
        let rest = cues.iter().filter(|cue| cue.start > 325.0).map(earlier);
        let mut job = job(&[("a", start.chain(rest).collect())]);
        let mut sound = hear(&voices, 0.0, 200.0);
        job.answer = job.listen(&sound);
        let part = |from: f64, to: f64| Voices {
            start: from,
            scores: voices.scores[(from / HOP) as usize..(to / HOP) as usize].to_vec(),
        };
        sound.add(&part(600.0, 600.1));
        job.follow(601.0, &sound);
        assert!(job.is_waiting());
        // That does not tell yet that the timing is another one here.
        sound.add(&part(600.0, 609.0));
        job.listen(&sound);
        assert!(job.is_waiting());
        sound.add(&part(600.0, 700.0));
        let answer = job.listen(&sound).unwrap();
        assert!(!job.is_waiting());
        assert!((only(&answer.segments, 650.0) - 675.0).abs() < 0.3);
    }

    #[test]
    fn tells_the_first_answer_when_it_is_steady() {
        let cues: Vec<Cue> = (0..40)
            .map(|line| f64::from(line) * 5.0 + 60.0)
            .map(|start| Cue::new(start, start + 2.0))
            .collect();
        let answer = |id: &str, offset| Answer {
            id: id.to_owned(),
            segments: vec![segment(0.0, offset)],
        };
        let sound = |seconds: f64| {
            let mut sound = Sound::default();
            sound.add(&Voices {
                start: 0.0,
                scores: vec![0.05; (seconds / HOP) as usize],
            });
            sound
        };
        let (little, much) = (sound(40.0), sound(CHOICE_ENDS + 10.0));
        let timing = |chance| Timing {
            segments: vec![segment(0.0, 0.0)],
            chances: vec![(0.0, chance)],
            fits: 0.0,
            seen: 0.0,
            belongs: Belongs::SURE,
        };
        let with = |viewer, chance| {
            let mut job = job(&[("a", cues.clone()), ("b", cues.clone())]);
            for one in &mut job.candidates {
                one.timing = Some(timing(chance));
            }
            job.viewer = viewer;
            job
        };
        let at = |viewer| with(viewer, LIKELY);
        // No line comes soon, so a number that still changes is not told. The same one again is.
        let mut waits = at(10.0);
        assert!(!waits.is_steady(&answer("a", -0.7), &little));
        assert!(!waits.is_steady(&answer("a", 0.3), &little));
        assert!(!waits.is_steady(&answer("b", 0.3), &little));
        assert!(waits.held_back().is_none());
        assert!(waits.is_steady(&answer("b", 0.35), &little));
        // The first line comes, with the answer or without it, and whatever is known now is better than nothing.
        assert!(at(59.0).is_steady(&answer("a", 9.0), &little));
        assert!(at(39.0).is_steady(&answer("a", -20.0), &little));
        waits.viewer = 59.0;
        assert_eq!(waits.held_back(), Some(answer("b", 0.35)));
        // Everything was heard before, or an answer is there already.
        assert!(at(10.0).is_steady(&answer("a", 1.0), &much));
        waits.viewer = 10.0;
        assert!(waits.show(&answer("a", 1.0)));
        assert!(waits.is_steady(&answer("a", 2.0), &little));
        assert!(waits.held_back().is_none());
        // What is almost certain waits for nothing.
        assert!(with(10.0, CERTAIN).is_steady(&answer("a", -0.7), &little));
        // It never waits long, and one that may be luck waits longer, also when it comes again.
        let waited = |chance, wait: Duration| {
            let mut waits = with(10.0, chance);
            for _ in 0..2 {
                waits.is_steady(&answer("a", 1.0), &little);
            }
            let early = waits.early.as_mut().unwrap();
            early.since = early.since.checked_sub(wait).unwrap();
            // The same again does not start the wait over, and another one does.
            waits.is_steady(&answer("a", 1.05), &little);
            let told = waits.held_back();
            waits.is_steady(&answer("a", 3.0), &little);
            assert_eq!(waits.held_back(), None);
            told.is_some()
        };
        let longer = HOLD_BACK + Duration::from_millis(100);
        assert!(waited(LIKELY, longer) && !waited(LIKELY - 0.01, longer));
        assert!(waited(
            LIKELY - 0.01,
            HOLD_BACK_DOUBTFUL + Duration::from_millis(100)
        ));
        let mut doubtful = with(10.0, LIKELY - 0.01);
        assert!(!doubtful.is_steady(&answer("a", 1.0), &little));
        assert!(!doubtful.is_steady(&answer("a", 1.0), &little));
    }

    /// What a look gave, without looking.
    fn look(contents: anyhow::Result<Contents>) -> Look {
        let (sender, receiver) = flume::unbounded();
        sender.send(contents).unwrap();
        Look {
            url: String::new(),
            audio_track: 0,
            contents: receiver,
            begun: Instant::now(),
            failed: 0,
            next: None,
        }
    }

    fn video(contents: anyhow::Result<Contents>) -> Video {
        let request = Request::of(Vec::new());
        Video {
            url: request.url.clone(),
            file: None,
            audio_track: 0,
            ear: Ear::new(None, &request.url, 0),
            sound: Sound::default(),
            unsaved: 0.0,
            look: look(contents),
            size: 0,
            is_checked: false,
            found: None,
            plays: None,
            embedded: None,
            direct: None,
            scout: Scout::new(),
        }
    }

    #[test]
    fn knows_nothing_from_another_file_than_the_one_that_plays() {
        let film = |size| {
            let cues = film(900.0).1;
            let subtitles = vec![Track {
                language: "eng".to_owned(),
                cues,
                text: true,
            }];
            Ok(Contents {
                subtitles,
                size,
                ..Contents::default()
            })
        };
        // The player does not know yet how big its file is.
        let mut right = video(film(5000));
        assert!(!right.know(None, true) && right.embedded.is_none());
        assert!(right.know(Some(5000.0), true) && right.embedded.as_ref().unwrap().len() == 1);
        assert!(!right.know(Some(5000.0), true) && right.embedded.as_ref().unwrap().len() == 1);
        // A short film that says that the server is busy. It is looked for again soon.
        let mut busy = video(film(70));
        assert!(busy.know(None, false));
        assert!(!busy.know(Some(5000.0), false));
        assert!(busy.embedded.as_ref().unwrap().is_empty() && busy.look.next.is_some());
        assert_eq!((busy.look.failed, busy.size), (1, 0));
        // That is no reason to fail again before the next look.
        assert!(!busy.know(Some(5000.0), true) && busy.look.failed == 1);
        let next = std::mem::replace(&mut busy.look, look(film(5000)));
        assert!(next.next.unwrap() <= Instant::now() + LOOK_AGAIN[0]);
        assert!(busy.know(Some(5000.0), true) && !busy.embedded.as_ref().unwrap().is_empty());
        let mut broken = video(Err(anyhow::anyhow!("the server answered 503")));
        // What cannot be read is known at once.
        assert!(!broken.know(None, true) && broken.embedded.as_ref().unwrap().is_empty());
        // It never gives up, but it asks less and less often.
        for _ in 0..=LOOK_AGAIN.len() {
            broken.forget();
        }
        let last = LOOK_AGAIN[LOOK_AGAIN.len() - 1] - Duration::from_secs(1);
        assert!(broken.look.next.unwrap() > Instant::now() + last);
    }

    #[test]
    fn tells_that_nothing_can_be_heard_and_goes_on() {
        let mut engine = Engine::new(None);
        let tracks = vec![Subtitle {
            id: "a".to_owned(),
            cues: film(900.0).1,
            can_replace: false,
        }];
        engine.start(Request::of(tracks), Arc::default());
        engine.video = Some(video(Ok(Contents::default())));
        let told = std::cell::RefCell::new(Vec::new());
        let send = |name: &str, value: Value| told.borrow_mut().push((name.to_owned(), value));
        engine.step(&send);
        assert!(told.borrow().iter().all(|(name, _)| name == PROGRESS));
        engine.job.as_mut().unwrap().unheard = DEAF_AFTER + 1.0;
        engine.step(&send);
        // Not again, also when the viewer goes on somewhere else.
        engine.job.as_mut().unwrap().jumped = Some(Instant::now());
        engine.step(&send);
        engine.job.as_mut().unwrap().jumped = None;
        let results: Vec<_> = told
            .borrow()
            .iter()
            .filter(|(name, _)| name == RESULT)
            .cloned()
            .collect();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].1["deaf"], true);
        assert!(results[0].1.get("error").is_none());
        // A source that gets better is counted again, and gives an answer.
        assert_eq!(engine.pause(), Some(PAUSE_LATER));
        let hears = |engine: &mut Engine, seconds| {
            engine.video.as_mut().unwrap().sound = hear(&film(900.0).0, 0.0, seconds);
            engine.job.as_mut().unwrap().heard();
            engine.step(&send);
        };
        hears(&mut engine, 2.0);
        assert_eq!(engine.pause(), Some(PAUSE_FIRST));
        assert_eq!(told.borrow().last().unwrap().0, PROGRESS);
        hears(&mut engine, 200.0);
        let last = told.borrow().last().unwrap().clone();
        assert_eq!(
            (last.0.as_str(), &last.1["answer"]["id"]),
            (RESULT, &json!("a"))
        );
    }

    #[test]
    fn a_number_only_grows_and_ends_with_an_answer() {
        let (voices, cues) = film(900.0);
        let backwards = cues.iter().rev();
        let backwards: Vec<Cue> = backwards
            .map(|cue| Cue::new(900.0 - cue.end, 900.0 - cue.start))
            .collect();
        for (lines, is_strange) in [(backwards, true), (later(&cues, 2.0), false)] {
            let mut engine = Engine::new(None);
            let tracks = vec![Subtitle {
                id: "a".to_owned(),
                cues: lines,
                can_replace: false,
            }];
            engine.start(Request::of(tracks), Arc::default());
            engine.video = Some(video(Ok(Contents::default())));
            let told = std::cell::RefCell::new(Vec::new());
            let send = |name: &str, value: Value| told.borrow_mut().push((name.to_owned(), value));
            let mut heard = 0.0;
            while !told.borrow().iter().any(|(name, _)| name == RESULT) {
                heard += 5.0;
                assert!(heard < 200.0, "no answer after all of that");
                engine.video.as_mut().unwrap().sound = hear(&voices, 0.0, heard);
                let job = engine.job.as_mut().unwrap();
                job.heard();
                // An answer that has to be steady first is told at the next step.
                if let Some(early) = &mut job.early {
                    early.since -= Duration::from_secs(10);
                }
                engine.step(&send);
            }
            let told = told.borrow();
            let numbers = told.iter().filter(|(name, _)| name == PROGRESS);
            let numbers: Vec<f64> = numbers
                .map(|(_, one)| one["progress"].as_f64().unwrap())
                .collect();
            assert!(
                numbers.windows(2).all(|two| two[0] <= two[1]),
                "{:?}",
                numbers
            );
            assert!(*numbers.last().unwrap() <= MOST_PROGRESS);
            let (_, result) = told.iter().find(|(name, _)| name == RESULT).unwrap();
            assert_eq!(result["strange"] == true, is_strange);
            assert_eq!(result["answer"].is_null(), is_strange);
        }
    }

    #[test]
    fn says_what_it_waits_for() {
        let mut job = job(&[("a", film(900.0).1)]);
        let told = std::cell::RefCell::new(Vec::new());
        let send = |_: &str, value: Value| told.borrow_mut().push(value["waits"].clone());
        job.tell_progress(&Sound::default(), &send);
        job.heard_at -= NO_SOUND;
        job.tell_progress(&Sound::default(), &send);
        job.heard();
        // Nobody says a word in it.
        let mut sound = Sound::default();
        sound.add(&Voices {
            start: 0.0,
            scores: vec![0.01; (NO_TALK / HOP) as usize + 100],
        });
        job.tell_progress(&sound, &send);
        // People talk, and only this subtitle has nothing there.
        job.heard();
        job.tell_progress(&hear(&film(900.0).0, 30.0, 90.0), &send);
        let waits = [Value::Null, json!("sound"), json!("talk"), Value::Null];
        assert_eq!(*told.borrow(), waits);
    }

    #[test]
    fn leaves_what_the_inside_of_the_file_knows() {
        let (voices, cues) = film(900.0);
        let mut job = job(&[("a", cues.clone()), ("b", later(&cues, 3.0))]);
        let inside = |id: &str| {
            let segments = vec![align::UNCHANGED];
            Answer {
                id: id.to_owned(),
                segments,
            }
        };
        job.compared(&[Inside::Fits(inside("a"), 0.9), Inside::Unknown]);
        job.inside = Some(inside("a"));
        let sound = hear(&voices, 0.0, 200.0);
        assert!(sound.asked(&cues) > ASKED_WHEN_LIKELY);
        assert!(job.answer(&sound).is_some());
        // The voices were not asked, so they say nothing against any of them.
        job.find_strangers();
        assert_eq!(job.fits, BTreeMap::from([("a".to_owned(), 0.9)]));
    }

    #[test]
    fn tells_of_others_that_are_found_after_the_answer() {
        let (voices, cues) = film(900.0);
        let backwards: Vec<Cue> = cues
            .iter()
            .rev()
            .map(|cue| Cue::new(900.0 - cue.end, 900.0 - cue.start))
            .collect();
        let sound = hear(&voices, 0.0, 150.0);
        // Much was heard before the viewer asked, so the answer is there before the others are read.
        let mut job = job(&[("strange", backwards.clone())]);
        assert_eq!(job.listen(&sound), None);
        assert!(job.is_hopeless(&sound, 900.0));
        job.told_no_match = true;
        assert!(!job.has_new_others());

        let track = |id: &str, cues: Vec<Cue>| Subtitle {
            id: id.to_owned(),
            cues,
            can_replace: false,
        };
        let tracks = vec![track("strange", backwards), track("a", later(&cues, 2.0))];
        job.join(Request::of(tracks), Arc::default());
        assert_eq!(job.listen(&sound), None);
        assert_eq!(job.others.len(), 1);
        assert!(job.has_new_others());
        assert!(!job.has_new_others());

        // The second one that agrees says that the first one is for another film.
        job.fits.clear();
        assert!(!job.is_strange_after_all());
        let second = Answer {
            id: "b".to_owned(),
            segments: job.others[0].segments.clone(),
        };
        job.others.push(second);
        assert!(job.is_strange_after_all() && !job.is_strange_after_all());
        assert!(job.blame_first() && job.fits.get("strange") == Some(&0.0));
    }

    #[test]
    fn says_how_it_stands_after_a_long_search_that_heard_little() {
        let (voices, cues) = film(900.0);
        let mut job = job(&[("a", cues)]);
        let little = hear(&voices, 0.0, 5.0);
        let mut viewer = 0.0;
        while job.searched < LONG_SEARCH - 1.0 {
            viewer += 1.0;
            job.follow(viewer, &little);
        }
        // Whoever jumps saw nothing of what is between.
        job.follow(viewer + 500.0, &little);
        assert!(!job.is_overdue(9000.0) && !job.is_hopeless(&little, 9000.0));
        job.follow(viewer + 501.0, &little);
        job.follow(viewer + 502.0, &little);
        assert!(job.is_overdue(9000.0) && job.is_hopeless(&little, 9000.0));
        assert!(!job.blame_first() && job.fits.is_empty());
        job.told_no_match = true;
        assert!(!job.is_overdue(9000.0));
    }

    #[test]
    fn says_how_it_stands_before_a_film_is_over() {
        let (voices, cues) = film(900.0);
        let mut job = job(&[("a", cues)]);
        let little = hear(&voices, 0.0, 5.0);
        // The viewer comes back to the last minute.
        job.viewer = 840.0;
        for second in 841..870 {
            job.follow(f64::from(second), &little);
        }
        assert!(!job.is_overdue(900.0));
        job.follow(870.0, &little);
        assert!(job.is_overdue(900.0) && job.is_hopeless(&little, 900.0));
        // Nobody knows how long this one is.
        assert!(!job.is_overdue(0.0));
    }

    #[test]
    fn the_voices_blame_none_that_the_file_has_the_lines_of() {
        let (voices, cues) = film(900.0);
        let backwards: Vec<Cue> = cues
            .iter()
            .rev()
            .map(|cue| Cue::new(900.0 - cue.end, 900.0 - cue.start))
            .collect();
        let mut job = job(&[("first", backwards.clone()), ("other", backwards)]);
        let fits = Answer {
            id: "other".to_owned(),
            segments: vec![align::UNCHANGED],
        };
        job.compared(&[Inside::Unknown, Inside::Fits(fits, 0.9)]);
        job.inside = None;
        job.listen(&hear(&voices, 0.0, 200.0));
        job.find_strangers();
        assert_eq!(job.fits.get("other"), Some(&0.9));
        // Only the timing of the first one was taken back.
        job.request.refused = true;
        job.find_strangers();
        assert_eq!(job.fits.get("other"), Some(&0.9));
        // Another file has other lines.
        job.hear_again();
        assert!(job.fits.is_empty() && job.proven.is_empty() && job.answer.is_none());
    }

    #[test]
    fn what_is_known_about_the_others_counts_for_the_first_one_at_once() {
        let (voices, cues) = film(900.0);
        let backwards: Vec<Cue> = cues
            .iter()
            .rev()
            .map(|cue| Cue::new(900.0 - cue.end, 900.0 - cue.start))
            .collect();
        let names = ["first", "b", "c", "d"];
        let mut job = job(&names.map(|name| (name, backwards.clone())));
        job.listen(&hear(&voices, 0.0, 200.0));
        job.candidates[0].asked = ASKED_OF_ANOTHER_VIDEO + 1.0;
        job.find_strangers();
        assert_eq!(job.fits.len(), names.len());
        assert!(job.is_strange());
    }

    #[test]
    fn believes_no_luck_when_nothing_fits_the_video() {
        let (voices, cues) = film(900.0);
        let mut job = job(&[("a", cues.clone()), ("b", cues.clone())]);
        job.listen(&hear(&voices, 0.0, 200.0));
        let first = &mut job.candidates[0];
        assert!(first.is_likely());
        // A few lines of it fit, and nothing is clear.
        (first.asked, first.clear_since, first.is_steady) = (ASKED + 1.0, None, false);
        job.candidates.truncate(1);
        job.fits.clear();
        let strangers = |count: usize| (0..count).map(|number| (format!("other {number}"), 0.0));
        job.fits.extend(strangers(ENOUGH_STRANGERS - 1));
        assert!(!job.is_known(&job.candidates[0]));
        job.fits.extend(strangers(ENOUGH_STRANGERS));
        assert!(job.is_known(&job.candidates[0]));
        job.find_strangers();
        assert_eq!(job.fits.get("a"), Some(&0.0));
        // One that fits says that it is the right video.
        job.fits.insert("fits".to_owned(), 0.8);
        assert!(!job.is_known(&job.candidates[0]));
    }

    #[test]
    fn a_clear_timing_gets_the_time_to_stay_the_same() {
        let (voices, cues) = film(900.0);
        let mut job = job(&[("a", later(&cues, 3.0))]);
        let sound = hear(&voices, 0.0, 200.0);
        job.listen(&sound);
        // It is clear only since a moment, and nobody can be sure of it yet.
        let first = &mut job.candidates[0];
        assert!(first.clear_since.is_some() && first.asked > ASKED_WHEN_LIKELY);
        assert!(!job.is_hopeless(&sound, 900.0));
        // Nothing more comes of a video that was heard already, so it is as good as it gets.
        job.is_over = true;
        job.listen(&sound);
        assert!(job.candidates[0].is_steady);
        // What is not clear is known by then.
        job.candidates[0].clear_since = None;
        assert!(job.is_hopeless(&sound, 900.0));
    }

    #[test]
    fn says_how_it_stands_when_hardly_anybody_talks() {
        let (voices, cues) = film(900.0);
        let backwards = cues.iter().rev();
        let few = backwards
            .step_by(40)
            .map(|cue| Cue::new(900.0 - cue.end, 900.0 - cue.start));
        let mut job = job(&[("few", few.collect())]);
        let sound = hear(&voices, 0.0, LONG_ENOUGH - 20.0);
        job.listen(&sound);
        assert!(!job.is_hopeless(&sound, 0.0));
        let sound = hear(&voices, 0.0, LONG_ENOUGH + 5.0);
        job.listen(&sound);
        assert!(job.is_hopeless(&sound, 0.0));
        // That is no reason to blame the subtitle.
        job.find_strangers();
        assert!(job.fits.get("few").is_none_or(|fits| *fits > 0.0));
    }

    #[test]
    fn a_line_moves_with_the_part_that_it_is_in() {
        let part = |from, offset| Segment {
            from,
            offset,
            rate: 1.0,
        };
        let one = [part(0.0, 1.0), part(100.0, 5.0)];
        assert_eq!(moved_at(&one, &one, 50.0), 0.0);
        assert_eq!(moved_at(&one, &[part(0.0, 1.0)], 50.0), 0.0);
        assert_eq!(moved_at(&one, &[part(0.0, 1.0)], 150.0), 4.0);
        assert_eq!(moved_at(&[], &one, 50.0), f64::INFINITY);
    }

    #[test]
    fn knows_a_stranger_to_the_lines_inside_the_file_after_a_few_lines() {
        let (voices, cues) = film(900.0);
        let mut backwards: Vec<Cue> = cues
            .iter()
            .map(|cue| Cue::new(900.0 - cue.end, 900.0 - cue.start))
            .collect();
        backwards.reverse();
        let sound = hear(&voices, 0.0, 60.0);
        let mut one = job(&[("strange", backwards)]);
        let asked = sound.asked(&one.candidates[0].track.cues);
        assert!((ASKED_OF_STRANGER..ASKED).contains(&asked), "{}", asked);
        one.listen(&sound);
        assert!(!one.is_hopeless(&sound, 900.0));
        one.compared(&[Inside::Strange]);
        assert!(one.is_hopeless(&sound, 900.0));
    }

    #[test]
    fn goes_on_slowly_before_a_subtitle_is_chosen() {
        let mut engine = Engine::new(None);
        engine.start(Request::of(Vec::new()), Arc::default());
        engine.video = Some(video(Ok(Contents::default())));
        assert_eq!(engine.pause(), Some(PAUSE_LATER));
        engine.video.as_mut().unwrap().sound = hear(&film(900.0).0, 0.0, HEARD_BEFORE + 5.0);
        assert_eq!(engine.pause(), Some(PAUSE_SLOW));
    }

    #[test]
    fn waits_for_nothing_without_a_job() {
        let mut engine = Engine::new(None);
        assert_eq!(engine.pause(), None);
        let request = Request::deserialize(&json!({ "id": 7, "url": "ftp://a/b" })).unwrap();
        engine.start(request, Arc::default());
        assert_eq!(engine.pause(), Some(PAUSE_LATER));
        let told = std::cell::RefCell::new(Vec::new());
        engine.step(&|name, value| told.borrow_mut().push((name.to_owned(), value)));
        assert_eq!(engine.pause(), None);
        assert_eq!(told.borrow()[0].1["error"], "this address cannot be read");
    }
}
