//! Finds the timing at which the lines of a subtitle are on screen while somebody talks.
//!
//! Every moment of the sound says something about every timing: that a line starts there, that it goes on, that nobody
//! has a line there. What all moments say together is a chance, so a short part of the film is enough when it is clear.
//! The film is looked at in short pieces, and between two pieces the timing can change: other versions of a film have
//! breaks and scenes that this one does not have.

#[path = "follow.rs"]
mod follow;

use super::{
    align::Segment,
    audio::HOP,
    passed::{Lines, Passed, Says},
    Cue,
};
use follow::follow;
use std::ops::Range;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    convert::TryFrom,
    ops::RangeInclusive,
    rc::Rc,
};

/// How likely it is that somebody talks, from 0 to 1, for every moment of a part of the video.
#[derive(Debug, Clone, PartialEq)]
pub struct Voices {
    pub start: f64,
    pub scores: Vec<f32>,
}

impl Voices {
    pub fn length(&self) -> f64 {
        self.scores.len() as f64 * HOP
    }
}

/// Where a moment is, compared with a line: right before it, in its first moments, while it is said, when it only
/// stays on screen to be read, and right after it. Everything else is far from every line.
const PLACES: usize = 5;
const STEPS: usize = 10;
/// What a moment says for every place, compared with a moment that is far from every line, as a natural logarithm: by how
/// likely it is that somebody talks, from 0 to 1, and by how much more is said right after it than right before it, from
/// a sudden end to a sudden start. Learned from seven films with hundreds of subtitles that people made, as the numbers
/// that make the right timing stand out most, and tried on films that they were not learned from.
const BY_SCORE: [[f32; STEPS]; PLACES] = [
    [
        0.089, 0.072, 0.067, 0.061, 0.047, 0.053, 0.011, -0.001, -0.090, -0.068,
    ],
    [
        -0.034, -0.039, -0.032, -0.076, -0.069, 0.020, 0.038, 0.012, 0.025, 0.058,
    ],
    [
        -0.049, -0.005, -0.011, 0.016, -0.051, -0.032, 0.001, 0.020, -0.001, 0.050,
    ],
    [
        0.014, 0.005, -0.012, 0.039, 0.011, -0.009, 0.005, 0.016, -0.002, 0.032,
    ],
    [
        -0.022, 0.028, 0.005, 0.008, 0.033, 0.047, -0.002, 0.017, -0.020, -0.010,
    ],
];
const BY_EDGE: [[f32; STEPS]; PLACES] = [
    [
        0.003, 0.004, 0.013, 0.006, -0.057, 0.025, 0.045, 0.046, 0.044, 0.019,
    ],
    [
        -0.028, -0.037, -0.055, -0.042, -0.046, -0.042, 0.057, 0.035, 0.017, -0.001,
    ],
    [
        0.010, 0.013, 0.045, 0.052, 0.002, -0.031, -0.007, -0.014, -0.017, -0.021,
    ],
    [
        0.027, 0.036, 0.022, 0.048, 0.004, -0.030, 0.000, -0.012, -0.023, -0.025,
    ],
    [
        -0.001, -0.002, -0.013, 0.036, -0.020, 0.014, 0.019, 0.074, 0.118, 0.112,
    ],
];

/// Adds what a value from 0 to 1 says for every place. Between two steps it is something of both.
fn add(said: &mut [f32; PLACES], table: &[[f32; STEPS]; PLACES], value: f32) {
    let at = (value * STEPS as f32 - 0.5).clamp(0.0, (STEPS - 1) as f32);
    let step = (at as usize).min(STEPS - 2);
    let share = at - step as f32;
    for (said, says) in said.iter_mut().zip(table) {
        *said += says[step] * (1.0 - share) + says[step + 1] * share;
    }
}

/// How many moments before and after a moment are compared, which is 0.3 seconds.
const REACH: usize = 18;

/// How much more is said right after every moment than right before it. 0 is a sudden end, 1 a sudden start, and a half
/// is no difference, or no sound to compare.
fn edges(scores: &[f32]) -> Vec<f32> {
    let mut sums = Vec::with_capacity(scores.len() + 1);
    let mut last = (0.0, 0);
    sums.push(last);
    for score in scores {
        if !score.is_nan() {
            last = (last.0 + f64::from(*score), last.1 + 1);
        }
        sums.push(last);
    }
    let mean = |from: usize, to: usize| {
        let ((before, first), (after, count)) = (sums[from], sums[to]);
        (count > first).then(|| (after - before) / f64::from(count - first))
    };
    let edge = |at: usize| {
        let before = mean(at.saturating_sub(REACH), at)?;
        let after = mean(at, (at + REACH).min(scores.len()))?;
        Some(((after - before) * 0.5 + 0.5) as f32)
    };
    let edges = (0..scores.len()).map(|at| edge(at).unwrap_or(0.5));
    edges.collect()
}

/// How long the edges of a line are.
const EDGE: f64 = 0.3;
/// Letters that are said in a second. A line stays longer than that, so people can read it.
const LETTERS: f64 = 14.0;
const SHORTEST_TALK: f64 = 0.6;
/// Lines that start this close to each other are one, in seconds.
const TOGETHER: f64 = 0.15;
/// Somebody talks where that is more likely than not.
const TALKS: f32 = 0.5;
/// What stays longer than this is a sign or the name of who made the subtitle. Nobody talks for so long in one line.
const LONGEST_LINE: f64 = 12.0;

/// A line and where the talk in it ends. Lines that touch stay apart, because every start tells something: in a subtitle
/// for television they all touch, and as one long line they would say nothing.
#[derive(Debug, Clone, Copy)]
struct Line {
    start: f64,
    talk: f64,
    end: f64,
    /// How much silence there is until the line before and the line after.
    before: f64,
    after: f64,
}

fn lines(cues: &[Cue]) -> Vec<Line> {
    let mut lines: Vec<Line> = Vec::with_capacity(cues.len());
    for cue in cues {
        let talk = match cue.length {
            0 => (cue.end - cue.start) * 0.75,
            length => (length as f64 / LETTERS).max(SHORTEST_TALK),
        };
        let talk = (cue.start + talk).min(cue.end);
        match lines.last_mut() {
            // Two people who talk at once are one line.
            Some(last) if cue.start - last.start < TOGETHER => {
                last.talk = last.talk.max(talk);
                last.end = last.end.max(cue.end);
            }
            _ => lines.push(Line {
                start: cue.start,
                talk,
                end: cue.end,
                before: EDGE,
                after: EDGE,
            }),
        }
    }
    for index in 1..lines.len() {
        let next = lines[index].start;
        let last = &mut lines[index - 1];
        let is_talk = last.end - last.start <= LONGEST_LINE;
        let (talk, end) = (last.talk, last.end);
        last.end = last.end.min(next);
        last.talk = last.talk.min(last.end);
        // The next line takes the place of this one. Who still talks then is heard during the next one.
        if is_talk && end > next {
            lines[index].talk = lines[index].talk.max(talk);
            lines[index].end = lines[index].end.max(end);
        }
        let half = (lines[index].start - lines[index - 1].end) / 2.0;
        lines[index - 1].after = half.min(EDGE);
        lines[index].before = half.min(EDGE);
    }
    lines
}

/// No film goes on for so long, in seconds, whatever a broken file says.
const LONGEST: f64 = 24.0 * 3600.0;

/// The film is looked at in pieces of this length, which is a whole number of moments.
pub const PIECE: f64 = MOMENTS as f64 * HOP;
const MOMENTS: usize = 1875;

fn moments(seconds: f64) -> i32 {
    (seconds / HOP).round() as i32
}

/// Where the places of a line start and where the last one ends, in moments.
type Borders = [i32; PLACES + 1];

impl Line {
    fn borders(&self, rate: f64) -> Borders {
        let (start, talk, end) = (self.start * rate, self.talk * rate, self.end * rate);
        [
            start - self.before,
            start,
            (start + EDGE).min(talk),
            talk,
            end,
            end + self.after,
        ]
        .map(moments)
    }
}

/// The chance that a subtitle was made from one of those inside the file.
const MADE_FROM_IT: f32 = 0.7;
/// A line that ends less than this before the next one starts ends because of it, so its end says nothing more, in seconds.
const FOLLOWS: f64 = 0.25;

/// When every single line starts and ends, in moments, to compare them with the ones inside the file.
#[derive(Default)]
struct Marks {
    starts: Vec<i32>,
    ends: Vec<i32>,
}

impl Marks {
    fn new(cues: &[Cue], rate: f64) -> Self {
        let mut starts: Vec<i32> = cues.iter().map(|cue| moments(cue.start * rate)).collect();
        starts.dedup();
        let next = cues.iter().skip(1).map(|cue| cue.start).chain([f64::MAX]);
        let last = cues
            .iter()
            .zip(next)
            .filter(|(cue, next)| next - cue.end >= FOLLOWS);
        let mut ends: Vec<i32> = last.map(|(cue, _)| moments(cue.end * rate)).collect();
        ends.sort_unstable();
        Self { starts, ends }
    }
}

struct Piece {
    /// How likely it is that somebody talks. Not a number where nothing was heard yet.
    scores: Vec<f32>,
    /// What a border says at every moment, from everything before it: one place ends there, and the next one starts.
    sums: [Vec<f32>; PLACES + 1],
    /// What the lines inside the file say, for each of its subtitles that passed here.
    passed: Vec<Says>,
    /// How often it changed.
    changes: u32,
}

impl Piece {
    fn empty() -> Self {
        Self {
            scores: vec![f32::NAN; MOMENTS],
            sums: Default::default(),
            passed: Vec::new(),
            changes: 0,
        }
    }

    fn is_whole(&self) -> bool {
        self.scores.iter().all(|score| !score.is_nan())
    }

    /// How many seconds of talk were heard in it.
    fn talk(&self) -> f64 {
        self.scores.iter().filter(|score| **score > TALKS).count() as f64 * HOP
    }

    fn add_up(&mut self) {
        self.changes += 1;
        let mut said = [0.0; PLACES];
        let edges = edges(&self.scores);
        self.sums.iter_mut().for_each(Vec::clear);
        for moment in 0..=MOMENTS {
            for (border, sums) in self.sums.iter_mut().enumerate() {
                let ends = if border > 0 { said[border - 1] } else { 0.0 };
                let starts = said.get(border).copied().unwrap_or(0.0);
                sums.push(ends - starts);
            }
            if let Some(score) = self.scores.get(moment).filter(|score| !score.is_nan()) {
                add(&mut said, &BY_SCORE, *score);
                add(&mut said, &BY_EDGE, edges[moment]);
            }
        }
    }

    /// What this piece says about offsets that grow, compared with a subtitle that has no lines here.
    fn says(&self, number: u32, lines: &[Borders], offsets: &[i32]) -> Vec<f32> {
        let mut says = vec![0.0; offsets.len()];
        let (Some(low), Some(high)) = (offsets.first(), offsets.last()) else {
            return says;
        };
        let start = number as i32 * MOMENTS as i32;
        let end = start + MOMENTS as i32;
        let first = lines.partition_point(|line| line[PLACES] + high < start);
        let last = lines.partition_point(|line| line[0] + low < end);
        for line in &lines[first..last] {
            // The offsets that bring this line into the piece.
            let from = offsets.partition_point(|offset| line[PLACES] + offset < start);
            let to = offsets.partition_point(|offset| line[0] + offset < end);
            for (says, offset) in says[from..to].iter_mut().zip(&offsets[from..to]) {
                for (border, sums) in line.iter().zip(&self.sums) {
                    *says += sums[(border + offset - start).clamp(0, MOMENTS as i32) as usize];
                }
            }
        }
        says
    }

    /// The same, with what the lines inside the file say.
    fn says_all(
        &self,
        number: u32,
        (lines, marks): (&[Borders], &Marks),
        offsets: &[i32],
    ) -> Vec<f32> {
        let mut says = self.says(number, lines, offsets);
        if !self.passed.is_empty() {
            let more = self.compare(number, marks, offsets);
            says.iter_mut()
                .zip(more)
                .for_each(|(says, more)| *says += more);
        }
        says
    }

    /// What the lines inside the file say about offsets that grow.
    fn compare(&self, number: u32, marks: &Marks, offsets: &[i32]) -> Vec<f32> {
        let start = number as i32 * MOMENTS as i32;
        let end = start + MOMENTS as i32;
        let (least, most) = (offsets[0], offsets[offsets.len() - 1]);
        let every = self.passed.iter().map(|track| {
            let mut says = vec![0.0; offsets.len()];
            for (times, track) in [(&marks.starts, &track.shows), (&marks.ends, &track.clears)] {
                let first = times.partition_point(|time| time + most < start);
                let last = times.partition_point(|time| time + least < end);
                for time in &times[first..last] {
                    let from = offsets.partition_point(|offset| time + offset < start);
                    let to = offsets.partition_point(|offset| time + offset < end);
                    for (says, offset) in says[from..to].iter_mut().zip(&offsets[from..to]) {
                        *says += track[(time + offset - start) as usize];
                    }
                }
            }
            says
        });
        let every: Vec<Vec<f32>> = every.collect();
        let share = MADE_FROM_IT / every.len() as f32;
        // It was made from one of them, or from none, and then they say nothing.
        let together = |at: usize| {
            let says = || every.iter().map(|says| says[at]);
            if says().all(|says| says == 0.0) {
                return 0.0;
            }
            let most = says().fold(0.0, f32::max);
            let sum: f32 = says().map(|says| share * (says - most).exp()).sum();
            most + (sum + (1.0 - MADE_FROM_IT) * (-most).exp()).ln()
        };
        (0..offsets.len()).map(together).collect()
    }
}

/// Everything that was heard of a video, and the lines inside it that passed.
#[derive(Default)]
pub struct Sound(BTreeMap<u32, Piece>, Lines);

impl Sound {
    pub fn add(&mut self, voices: &Voices) {
        let first = (voices.start / HOP).round() as i64;
        let mut changed = Vec::new();
        for (index, score) in voices.scores.iter().enumerate() {
            let Ok(moment) = usize::try_from(first + index as i64) else {
                continue;
            };
            let number = (moment / MOMENTS) as u32;
            if changed.last() != Some(&number) {
                changed.push(number);
            }
            self.0.entry(number).or_insert_with(Piece::empty).scores[moment % MOMENTS] = *score;
        }
        for number in changed {
            self.0.entry(number).and_modify(Piece::add_up);
        }
    }

    /// Takes in the lines of the subtitles inside the file.
    pub fn see(&mut self, passed: &Passed) {
        if !(passed.from < passed.until && passed.until < LONGEST) || passed.tracks.is_empty() {
            return;
        }
        self.1.add(passed);
        for number in (passed.from.max(0.0) / PIECE) as u32..=(passed.until / PIECE) as u32 {
            let piece = self.0.entry(number).or_insert_with(Piece::empty);
            piece.passed = self.1.says(f64::from(number) * PIECE, MOMENTS);
            piece.add_up();
        }
    }

    fn is_heard(&self, moment: usize) -> bool {
        let piece = self.0.get(&((moment / MOMENTS) as u32));
        piece.is_some_and(|piece| !piece.scores[moment % MOMENTS].is_nan())
    }

    /// The first time between two times from which nothing was heard for a second.
    pub fn missing(&self, from: f64, to: f64) -> Option<f64> {
        let second = (1.0 / HOP) as usize;
        let first = (from.max(0.0) / HOP).ceil() as usize;
        let last = ((to / HOP) as usize).saturating_sub(second);
        let mut moment = first;
        while moment <= last {
            match (moment..moment + second)
                .rev()
                .find(|moment| self.is_heard(*moment))
            {
                Some(heard) => moment = heard + 1,
                None => return Some(moment as f64 * HOP),
            }
        }
        None
    }

    /// So many seconds were heard between two times of the video. Nothing when lines inside the file passed there too.
    fn only_heard(&self, low: f64, high: f64) -> Option<f64> {
        let mut heard = 0;
        for (number, piece) in self.0.range((low / PIECE) as u32..=(high / PIECE) as u32) {
            if !piece.passed.is_empty() {
                return None;
            }
            let start = f64::from(*number) * PIECE;
            let at = |time: f64| (((time - start) / HOP).max(0.0) as usize).min(MOMENTS);
            let scores = &piece.scores[at(low)..at(high)];
            heard += scores.iter().filter(|score| !score.is_nan()).count();
        }
        Some(heard as f64 * HOP)
    }

    /// How many seconds were heard.
    pub fn seconds(&self) -> f64 {
        let heard = self.0.values().flat_map(|piece| &piece.scores);
        heard.filter(|score| !score.is_nan()).count() as f64 * HOP
    }

    /// How many lines of a subtitle there was talk for in what was heard. Where it has no line, like in an introduction, and
    /// where nobody talks, nothing can be found out about it, however long that is.
    pub fn asked(&self, cues: &[Cue]) -> f64 {
        let is_talk = |cue: &&Cue| cue.end - cue.start <= LONGEST_LINE;
        let is_heard = |cue: &&Cue| self.is_heard((cue.start.max(0.0) / HOP) as usize);
        let lines = cues.iter().filter(is_talk).filter(is_heard).count();
        // A line takes a second at least.
        self.talk().min(lines as f64)
    }

    /// How many seconds of talk were heard.
    pub fn talk(&self) -> f64 {
        self.0.values().map(Piece::talk).sum()
    }

    /// A time in every piece of which something was heard.
    pub fn times(&self) -> impl Iterator<Item = f64> + '_ {
        self.0
            .keys()
            .map(|number| (f64::from(*number) + 0.5) * PIECE)
    }

    /// What was heard, in parts without a gap.
    pub fn parts(&self) -> Vec<Voices> {
        let mut parts: Vec<Voices> = Vec::new();
        let mut next = None;
        for (number, piece) in &self.0 {
            for (index, score) in piece
                .scores
                .iter()
                .enumerate()
                .filter(|(_, score)| !score.is_nan())
            {
                let moment = *number as usize * MOMENTS + index;
                match parts.last_mut() {
                    Some(part) if next == Some(moment) => part.scores.push(*score),
                    _ => parts.push(Voices {
                        start: moment as f64 * HOP,
                        scores: vec![*score],
                    }),
                }
                next = Some(moment + 1);
            }
        }
        parts
    }
}

/// The speed that is meant. A saved one was written as a text in between, and its last digit can be another one then.
pub fn usual_speed(rate: f64) -> f64 {
    let mut speeds = SPEEDS.iter().map(|speed| speed.0);
    speeds
        .find(|speed| (speed - rate).abs() < 1e-6)
        .unwrap_or(rate)
}

/// Speeds and how common they are. Films run with 23.976, 24 or 25 pictures in a second.
const SPEEDS: [(f64, f64); 11] = [
    (1.0, 0.9),
    (25.0 / (24_000.0 / 1001.0), 0.025),
    ((24_000.0 / 1001.0) / 25.0, 0.025),
    (1.001, 0.002),
    (1.0 / 1.001, 0.002),
    (25.0 / 24.0, 0.005),
    (24.0 / 25.0, 0.005),
    // Some were changed more than once.
    (1.002, 5e-5),
    (1.0 / 1.002, 5e-5),
    (1.0406, 0.002),
    (1.0 / 1.0406, 0.002),
];

/// The timing of a whole subtitle, and how sure it is.
#[derive(Debug, Clone, PartialEq)]
pub struct Timing {
    pub segments: Vec<Segment>,
    /// The chance that the timing is right, from 0 to 1, for every piece that was heard.
    pub(super) chances: Vec<(f64, f64)>,
    /// How likely everything that was heard is with these lines, as a natural logarithm. Of two subtitles for the same
    /// video, the one with more of it fits better: its lines are all there, and its timing changes less often.
    pub fits: f64,
    /// What the lines inside the file say about it, as a natural logarithm. That is no part of `fits`: a subtitle that was
    /// made from another disc is not a worse one.
    pub seen: f64,
    pub belongs: Belongs,
}

/// How much more likely the lines are the ones of this film than of another one, as natural logarithms. Three lines of
/// another film fit some place by luck, and then the timing there looks clear.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Belongs {
    /// After everything that was heard.
    pub all: f64,
    /// In the clearest part of it. A long introduction says nothing about the rest.
    pub part: f64,
}

/// From here on it can be the right film, and from here on it is.
const LIKELY_BELONGS: f64 = 3.0;
const BELONGS: f64 = 6.0;

impl Belongs {
    const UNKNOWN: Self = Self {
        all: 0.0,
        part: 0.0,
    };
    #[cfg(test)]
    pub const SURE: Self = Self {
        all: 20.0,
        part: 20.0,
    };

    pub fn is_likely(self) -> bool {
        self.part >= LIKELY_BELONGS
    }

    pub fn is_sure(self) -> bool {
        self.part >= BELONGS
    }
}

/// The chance from which a timing can be shown. It is looked at again with everything that is heard later.
const LIKELY: f64 = 0.8;
/// The chance from which a piece can begin a part with another offset, and with one that is seconds away: talk that nobody
/// translated fits some lines far away by luck.
const BEGINS: f64 = 0.5;
const BEGINS_FAR: f64 = 0.9;
const FAR_STEP: f64 = 5.0;
/// Lines that belong to a time far away, in seconds, fit talk that nobody translated by luck now and then. So many of
/// those offsets are wrong that this one has to be surer. Small changes that add up to a far offset are none of those.
const FAR_AWAY: f64 = 60.0;
const LIKELY_FAR: f64 = 0.9;

impl Timing {
    /// Whether the timing can be shown at a time of the video. When most of the film is clear, a part that is not clear
    /// follows the rest of it.
    pub fn is_clear(&self, time: f64) -> bool {
        if !self.belongs.is_likely() || self.belongs.all < 0.0 && !self.belongs.is_sure() {
            return false;
        }
        let least = self.least(time);
        let clear = self.chances.iter().filter(|piece| piece.1 >= least);
        self.is_sure(time) || clear.count() * 2 > self.chances.len()
    }

    /// Whether what was heard at this time of the video is enough, without the rest of it.
    pub fn is_sure(&self, time: f64) -> bool {
        self.chance(time) >= self.least(time)
    }

    /// The chance that a timing needs at a time of the video.
    fn least(&self, time: f64) -> f64 {
        let mut until_now = self
            .segments
            .iter()
            .enumerate()
            .take_while(|(index, segment)| *index == 0 || segment.from <= time);
        let mut before = 0.0;
        let is_far = until_now.any(|(_, segment)| {
            let moved = segment.offset - std::mem::replace(&mut before, segment.offset);
            moved.abs() >= FAR_AWAY
        });
        if is_far {
            LIKELY_FAR
        } else {
            LIKELY
        }
    }

    /// The chance that the timing is right at a time of the video.
    pub fn chance(&self, time: f64) -> f64 {
        let next = self.chances.partition_point(|piece| piece.0 <= time);
        self.chances
            .get(next.max(1) - 1)
            .map_or(0.0, |piece| piece.1)
    }
}

const STEP: f64 = 0.1;
/// How far two timings can be from each other and still be the same.
const SAME: f64 = 0.35;
/// The chance that the timing changes from one piece to the next, and that it moves by one step.
const CHANGES: f64 = 0.002;
const MOVES: f64 = 0.004;
/// How far it changes, in seconds. A few seconds are as common as everything else, and five minutes hardly ever happen.
const NEAR: f64 = 5.0;
/// Many subtitles are put together from several releases, so a step of less than two seconds is common: its chance from one
/// piece to the next, and how far it goes, in seconds.
const STEPS_UP: f64 = 0.04;
const CLOSE: f64 = 0.7;
/// A smaller change is no scene that is there twice or not at all, in seconds.
const SMALL_CHANGE: f64 = 1.0;
const FAR: f64 = 60.0;
/// The chance that a piece has nothing to do with the lines: music, noise, talk that nobody translated. Where the
/// subtitle has no line at all, that is common: an introduction, the titles, a song.
const STRANGE: f32 = 0.05;
const STRANGE_WITHOUT_LINES: f32 = 0.8;
/// The chance that the subtitle belongs to another film. Its lines fit every piece somewhere too, but each one with
/// another offset.
const OTHER: f64 = 0.05;
/// A speed that is less likely than this after five minutes is not looked at any more. An introduction fits a wrong speed
/// by chance too, so that has to be very unlikely.
const NO_SPEED: f64 = 1e-8;
const ENOUGH_PIECES: usize = 10;

/// Another speed has to be so many times surer than the one that is on screen.
const SURER: f64 = 20.0;
/// Another timing has to be so much likelier than the one that is on screen, as a natural logarithm.
const WORTH_A_MOVE: f64 = 2.0;
/// So many seconds behind the viewer it still says something about two timings that differ ever since.
const STILL_COUNTS: f64 = 240.0;
/// What moves no line by more than this, in seconds, only makes the same timing more exact.
pub const SMALL_MOVE: f64 = 0.25;

/// Chances around zero that fall to a third in this many seconds.
fn around(offset: f64, spread: f64) -> f64 {
    (-offset.abs() / spread).exp() * STEP / (2.0 * spread)
}

/// How common an offset is, before anything is heard. Most subtitles are right or a few seconds away.
fn common(offset: f64, range: f64) -> f64 {
    0.4 * around(offset, 0.3) + 0.35 * around(offset, 5.0) + 0.25 * STEP / (2.0 * range)
}

/// Moves all chances to both sides, so that they fall to a third in this many seconds.
fn spread_out(chances: &[f32], seconds: f64) -> Vec<f32> {
    let fall = (-STEP / seconds).exp() as f32;
    let share = (STEP / (2.0 * seconds)) as f32;
    let mut out = vec![0.0; chances.len()];
    let mut left = 0.0;
    for (out, chance) in out.iter_mut().zip(chances) {
        left = left * fall + chance;
        *out += left * share;
    }
    let mut right = 0.0;
    for (out, chance) in out.iter_mut().zip(chances).rev() {
        *out += right * share;
        right = (right + chance) * fall;
    }
    out
}

/// Where the timing can be after it changed.
fn changed(chances: &[f32], range: f64) -> Vec<f32> {
    let near = spread_out(chances, NEAR);
    let far = spread_out(chances, FAR);
    let anywhere = chances.iter().sum::<f32>() * (STEP / (2.0 * range)) as f32;
    let both = near.iter().zip(&far);
    both.map(|(near, far)| 0.5 * near + 0.45 * far + 0.05 * anywhere)
        .collect()
}

/// So many pieces that nobody heard are passed at once. That gives almost the same as one after the other.
const STRIDE: u32 = 4;

/// The chances some pieces later. The timing can stay, move a little or change until then.
fn onward(mut chances: Vec<f32>, range: f64, mut pieces: u32) -> Vec<f32> {
    let last = chances.len() - 1;
    while pieces > 0 {
        let stride = pieces.min(STRIDE);
        pieces -= stride;
        let changes = (CHANGES * f64::from(stride)) as f32;
        let moves = (MOVES * f64::from(stride)) as f32;
        let steps = (STEPS_UP * f64::from(stride)).min(0.5) as f32;
        let stays = 1.0 - changes - 2.0 * moves - steps;
        let close = spread_out(&chances, CLOSE);
        let mut later = changed(&chances, range);
        later[0] = stays * chances[0] + moves * (chances[0] + chances[1]) + changes * later[0];
        later[last] = stays * chances[last]
            + moves * (chances[last - 1] + chances[last])
            + changes * later[last];
        for (later, near) in later[1..last].iter_mut().zip(chances.windows(3)) {
            *later = stays * near[1] + moves * (near[0] + near[2]) + changes * *later;
        }
        for (later, close) in later.iter_mut().zip(&close) {
            *later += steps * close;
        }
        chances = later;
    }
    chances
}

fn multiply(chances: &mut [f32], by: &[f32]) {
    let both = chances.iter_mut().zip(by);
    both.for_each(|(chance, by)| *chance *= by);
}

/// Makes the chances add up to 1 and gives the logarithm of what they added up to.
fn whole(chances: &mut [f32]) -> f64 {
    let sum = chances.iter().sum::<f32>().max(f32::MIN_POSITIVE);
    chances.iter_mut().for_each(|chance| *chance /= sum);
    f64::from(sum).ln()
}

/// What one piece says about every offset.
struct Said {
    /// How well every offset fits, compared with the one that fits best.
    chances: Vec<f32>,
    /// What the best one says, as a natural logarithm.
    most: f32,
    /// What all offsets say together, when none of them is more likely than another.
    usual: f64,
}

impl Said {
    fn new(says: &[f32]) -> Self {
        let most = says.iter().copied().fold(f32::MIN, f32::max);
        let mut chances: Vec<f32> = says.iter().map(|says| (says - most).exp()).collect();
        let usual = chances.iter().sum::<f32>() / chances.len() as f32;
        for (chance, says) in chances.iter_mut().zip(says) {
            // Only an offset that brings no line here says nothing at all.
            let strange = match *says {
                0.0 => STRANGE_WITHOUT_LINES,
                _ => STRANGE,
            };
            *chance = *chance * (1.0 - strange) + usual * strange;
        }
        Self {
            chances,
            most,
            usual: f64::from(usual.ln() + most),
        }
    }
}

/// How much more pieces that follow each other say with one offset than each one with its own. The lines of another film
/// fit every piece somewhere too. Long music can hide that a subtitle is right, so the clearest part of the film counts.
#[derive(Default)]
struct Together {
    pieces: u32,
    all: f64,
    least: f64,
    part: f64,
}

impl Together {
    fn add(&mut self, more: f64) {
        self.pieces += 1;
        self.all += more;
        self.least = self.least.min(self.all);
        self.part = self.part.max(self.all - self.least);
    }

    /// A part can start and end anywhere, so one of them is clear by chance more often.
    fn sum(&self) -> f64 {
        self.all
            .max(self.part - 2.0 * f64::from(self.pieces.max(1)).ln())
    }
}

/// A piece that was heard, and what the others say about it.
struct Heard {
    number: u32,
    said: Rc<Said>,
    /// The chances after this piece and all pieces before it.
    until: Vec<f32>,
    /// How likely this piece is after the ones before it, as a natural logarithm.
    fits: f64,
    /// The chances after all pieces that come later, or nothing as long as those are not known.
    after: Vec<f32>,
}

/// Below this share of itself a chance that changes makes no difference any more.
const NO_CHANGE: f32 = 1e-3;

impl Heard {
    /// The chances after everything that was heard.
    fn chances(&self) -> Vec<f32> {
        let mut chances = self.until.clone();
        multiply(&mut chances, &self.after);
        whole(&mut chances);
        chances
    }

    fn has_after(&self, after: &[f32]) -> bool {
        let is_same = |(a, b): (&f32, &f32)| (a - b).abs() <= NO_CHANGE * a.max(*b);
        !self.after.is_empty() && self.after.iter().zip(after).all(is_same)
    }
}

/// A speed that the subtitle can have.
struct Speed {
    rate: f64,
    common: f64,
    lines: Vec<Borders>,
    marks: Marks,
    /// What a piece that was heard to its end says never changes, so it is worked out once.
    known: HashMap<u32, (u32, Rc<Said>)>,
    heard: Vec<Heard>,
    /// The chance of this speed.
    share: f64,
}

impl Speed {
    /// What one piece says about every offset, or nothing where nothing was heard.
    fn says(&mut self, sound: &Sound, number: u32, offsets: &[i32]) -> Option<Rc<Said>> {
        let piece = sound.0.get(&number)?;
        // The lines inside the file can pass after the piece was heard.
        let known = self.known.get(&number);
        if let Some((_, said)) = known.filter(|(changes, _)| *changes == piece.changes) {
            return Some(said.clone());
        }
        let lines = (&self.lines[..], &self.marks);
        let said = Rc::new(Said::new(&piece.says_all(number, lines, offsets)));
        if piece.is_whole() {
            self.known.insert(number, (piece.changes, said.clone()));
        }
        Some(said)
    }

    /// Takes in what was heard. How likely that is with this speed, and how much more its pieces say together than
    /// apart, both as natural logarithms.
    fn hear(
        &mut self,
        sound: &Sound,
        numbers: &[u32],
        offsets: &[i32],
        range: f64,
    ) -> (f64, Together) {
        let mut pieces = Vec::with_capacity(numbers.len());
        for number in numbers {
            pieces.extend(
                self.says(sound, *number, offsets)
                    .map(|said| (*number, said)),
            );
        }
        // Nothing that comes later changes the chances after the first pieces.
        let is_same = |(heard, (number, said)): &(&Heard, &(u32, Rc<Said>))| {
            heard.number == *number && Rc::ptr_eq(&heard.said, said)
        };
        let same = self.heard.iter().zip(&pieces).take_while(is_same).count();
        self.heard.truncate(same);
        for (number, said) in pieces.into_iter().skip(same) {
            let mut until: Vec<f32> = match self.heard.last() {
                Some(before) => onward(before.until.clone(), range, number - before.number),
                None => {
                    let offsets = offsets.iter().map(|offset| f64::from(*offset) * HOP);
                    offsets.map(|offset| common(offset, range) as f32).collect()
                }
            };
            multiply(&mut until, &said.chances);
            self.heard.push(Heard {
                number,
                fits: whole(&mut until) + f64::from(said.most),
                said,
                until,
                after: Vec::new(),
            });
        }
        self.look_back(offsets.len(), range);

        let mut together = Together::default();
        let apart = self.heard.iter().map(|heard| heard.fits - heard.said.usual);
        apart.for_each(|more| together.add(more));
        let fits: f64 = self.heard.iter().map(|heard| heard.fits).sum();
        (self.common.ln() + fits, together)
    }

    /// Later pieces say something about the ones before them too. Far enough back that makes no difference any more.
    fn look_back(&mut self, count: usize, range: f64) {
        let mut after = vec![1.0 / count as f32; count];
        for index in (0..self.heard.len()).rev() {
            let (before, heard) = self.heard.split_at_mut(index);
            let heard = &mut heard[0];
            if heard.has_after(&after) {
                return;
            }
            if let Some(before) = before.last() {
                let mut chances = after.clone();
                multiply(&mut chances, &heard.said.chances);
                whole(&mut chances);
                let mut next = onward(chances, range, heard.number - before.number);
                whole(&mut next);
                heard.after = std::mem::replace(&mut after, next);
            } else {
                heard.after = std::mem::take(&mut after);
            }
        }
    }
}

/// A subtitle that is compared with more and more of the sound.
pub struct Match {
    lines: Vec<Line>,
    range: f64,
    /// In moments.
    offsets: Vec<i32>,
    speeds: Vec<Speed>,
    /// The speed of the last timing. Two that are almost the same take turns otherwise, and every line moves each time.
    rate: f64,
    belongs: Belongs,
}

impl Match {
    /// The offset is looked for up to `range` seconds away from zero.
    pub fn new(cues: &[Cue], range: f64) -> Self {
        let lines = lines(cues);
        let steps = (range / STEP) as i32;
        let speeds = SPEEDS.iter().map(|(rate, common)| Speed {
            rate: *rate,
            common: *common,
            lines: lines.iter().map(|line| line.borders(*rate)).collect(),
            marks: Marks::new(cues, *rate),
            known: HashMap::new(),
            heard: Vec::new(),
            share: 0.0,
        });
        Self {
            range,
            offsets: (-steps..=steps)
                .map(|step| moments(f64::from(step) * STEP))
                .collect(),
            speeds: speeds.collect(),
            rate: 1.0,
            belongs: Belongs::UNKNOWN,
            lines,
        }
    }

    /// The voices alone decide, whatever the lines inside the file say.
    pub fn by_voices(mut self) -> Self {
        for speed in &mut self.speeds {
            speed.marks = Marks::default();
        }
        self
    }

    /// Takes in some pieces with every speed, and tells how likely those are with all speeds together. A speed that is
    /// out is not looked at again.
    fn hear(&mut self, sound: &Sound, numbers: &[u32]) -> f64 {
        let mut fits = Vec::with_capacity(self.speeds.len());
        for speed in &mut self.speeds {
            fits.push(speed.hear(sound, numbers, &self.offsets, self.range));
        }
        let most = fits.iter().map(|fits| fits.0).fold(f64::MIN, f64::max);
        let all: f64 = fits.iter().map(|fits| (fits.0 - most).exp()).sum();
        let speeds = || self.speeds.iter().zip(&fits);
        let most_of = |says: fn(&Together) -> f64| {
            let every = speeds().map(|(speed, fits)| speed.common.ln() + says(&fits.1));
            every.fold(f64::MIN, f64::max)
        };
        let together = most_of(Together::sum);
        self.belongs = Belongs {
            all: most_of(|together| together.all),
            part: most_of(|together| together.part),
        };
        let is_this_film = 1.0 / (1.0 + (OTHER.ln() - together).exp());
        let is_enough = numbers.len() >= ENOUGH_PIECES;
        let mut fits = fits.iter();
        self.speeds.retain_mut(|speed| {
            let share = fits.next().map_or(0.0, |fits| (fits.0 - most).exp() / all);
            speed.share = share * is_this_film;
            !is_enough || share > NO_SPEED
        });
        most + all.ln()
    }

    /// The most likely timing after everything that was heard until now.
    pub fn fit(&mut self, sound: &Sound) -> Option<Timing> {
        let numbers: Vec<u32> = sound.0.keys().copied().collect();
        if self.lines.is_empty() || numbers.is_empty() {
            return None;
        }
        // Much can be there at once, from another time. A part of it is enough to know which speeds are out.
        if self.speeds.len() == SPEEDS.len() && numbers.len() > ENOUGH_PIECES {
            self.hear(sound, &numbers[..ENOUGH_PIECES]);
        }
        let mut fits = self.hear(sound, &numbers);
        let share = |speed: &Speed| {
            let is_same = speed.rate == self.rate;
            speed.share * if is_same { SURER } else { 1.0 }
        };
        let speeds = self.speeds.iter().enumerate();
        let (surest, best) = speeds.max_by(|a, b| share(a.1).total_cmp(&share(b.1)))?;
        self.rate = best.rate;
        let steps = (self.offsets.len() / 2) as i32;
        let mut chances = Vec::with_capacity(best.heard.len());
        // The pieces that follow each other with the same offset.
        let mut runs: Vec<(u32, u32, f64)> = Vec::new();
        let mut is_known = false;
        for (index, heard) in best.heard.iter().enumerate() {
            let number = heard.number;
            let known = self.speeds.iter().map(|speed| speed.heard[index].chances());
            let known: Vec<Vec<f32>> = known.collect();
            let all = known[surest].iter().enumerate();
            let (step, _) = all.max_by(|a, b| a.1.total_cmp(b.1))?;
            let offset = f64::from(step as i32 - steps) * STEP;
            // Other speeds can put the same line on screen here.
            let middle = (f64::from(number) + 0.5) * PIECE;
            let line = (middle - offset) / best.rate;
            let same = self.speeds.iter().zip(&known).map(|(speed, chances)| {
                let at = |line: f64| {
                    let step = ((middle - line * speed.rate) / STEP).round() as i32;
                    (step + steps).clamp(0, 2 * steps) as usize
                };
                let near = &chances[at(line + SAME)..=at(line - SAME)];
                speed.share * f64::from(near.iter().sum::<f32>())
            });
            let chance = same.sum::<f64>().min(1.0);
            chances.push((f64::from(number) * PIECE, chance));
            let is_far = is_known
                && runs
                    .last()
                    .is_some_and(|run| (run.2 - offset).abs() >= FAR_STEP);
            let is_clear = chance >= if is_far { BEGINS_FAR } else { BEGINS };
            match runs.last_mut() {
                Some(run) if !is_clear || (run.2 - offset).abs() < SAME => run.1 = number,
                // Nothing before it was clear, so that follows this piece.
                Some(run) if !is_known => *run = (run.0, number, offset),
                _ => runs.push((number, number, offset)),
            }
            is_known |= is_clear;
        }

        let lines: Vec<Borders> = self
            .lines
            .iter()
            .map(|line| line.borders(best.rate))
            .collect();
        let clear = numbers.iter().zip(&chances);
        let clear = clear.filter(|(_, (_, chance))| *chance >= BEGINS);
        let clear: BTreeSet<u32> = clear.map(|(number, _)| *number).collect();
        let mut segments: Vec<Segment> = Vec::with_capacity(runs.len());
        // Before the small steps after the voices, because `fits` is from there too.
        let mut whole = Vec::with_capacity(runs.len());
        for (first, last, offset) in runs {
            let all = (&lines[..], &best.marks);
            let (offset, more) = exact(sound, all, first..=last, moments(offset))?;
            // Two subtitles are compared by how well they fit, not by how close they are to a step.
            fits += more;
            whole.push(Segment {
                from: f64::from(first) * PIECE,
                rate: best.rate,
                offset,
            });
            for (first, offset) in follow(sound, &lines, (first..=last, &clear), moments(offset)) {
                let from = segments.last().map_or(0.0, |before| {
                    let offsets = (before.offset, offset);
                    self.change(sound, (best.rate, &lines), offsets, (first, before.from))
                });
                segments.push(Segment {
                    from,
                    rate: best.rate,
                    offset,
                });
            }
        }
        let seen = seen(sound, &best.marks, &whole);
        Some(Timing {
            segments,
            chances,
            fits: fits - seen,
            seen,
            belongs: self.belongs,
        })
    }

    /// How likely a timing is after what one piece said, as a natural logarithm, and its offset there. Nothing when its
    /// speed is out.
    fn weigh(&self, segments: &[Segment], index: usize) -> Option<(f64, f64)> {
        let steps = (self.offsets.len() / 2) as i32;
        let middle = (f64::from(self.speeds.first()?.heard[index].number) + 0.5) * PIECE;
        let next = segments.partition_point(|one| one.from <= middle);
        let segment = segments.get(next.max(1) - 1)?;
        let mut speeds = self.speeds.iter();
        let speed = speeds.find(|speed| speed.rate == segment.rate)?;
        let said = &speed.heard[index].said;
        let step = (segment.offset / STEP).round() as i32 + steps;
        let chance = said.chances.get(step as usize)?;
        Some((f64::from(chance.ln() + said.most), segment.offset))
    }

    /// How much likelier a timing is than the one on screen after what the pieces of a part said. Nothing when a speed is
    /// out. The steps that were saved cost nothing: what was heard when they were found is not known any more.
    fn gain(
        &self,
        (shown, saved): (&[Segment], &[Segment]),
        timing: &[Segment],
        part: Range<usize>,
    ) -> Option<f64> {
        let count = self.speeds.first()?.heard.len();
        let around_it = part.start.saturating_sub(1)..(part.end + 1).min(count);
        let is_saved = |both: &[(f64, f64)]| {
            let mut steps = saved.windows(2);
            let is_near = |step: &Segment, now: f64| (step.offset - now).abs() <= SMALL_MOVE;
            steps.any(|step| is_near(&step[0], both[0].1) && is_near(&step[1], both[1].1))
        };
        let weigh = |segments: &[Segment]| {
            let pieces = around_it.clone().map(|index| self.weigh(segments, index));
            let pieces: Vec<(f64, f64)> = pieces.collect::<Option<_>>()?;
            let inside = &pieces[part.start - around_it.start..part.end - around_it.start];
            // Smaller ones only make the same timing more exact.
            let is_step = |both: &&[(f64, f64)]| (both[0].1 - both[1].1).abs() > SMALL_MOVE;
            let steps = pieces.windows(2).filter(is_step);
            let cost = |both: &[(f64, f64)]| {
                let far = (both[1].1 - both[0].1).abs();
                (STEPS_UP * around(far, CLOSE) + CHANGES * around(far, FAR)).ln() - STEP.ln()
            };
            let costs: f64 = steps.filter(|both| !is_saved(both)).map(cost).sum();
            Some(inside.iter().map(|piece| piece.0).sum::<f64>() + costs)
        };
        Some(weigh(timing)? - weigh(shown)?)
    }

    /// The parts of the film in which another timing puts the lines somewhere else than the one on screen, and whether they
    /// stay where they are there. They only move when that is much likelier. What was heard since the two began to differ
    /// counts, also when the viewer passed it: a small step only shows itself after a few lines.
    fn parts(
        &self,
        shown: (&[Segment], &[Segment]),
        timing: &[Segment],
        viewer: f64,
    ) -> Vec<(Range<f64>, bool)> {
        let heard = self.speeds.first().map_or(&[][..], |speed| &speed.heard);
        let start = |index: usize| f64::from(heard[index].number) * PIECE;
        let differs = |index: usize| !is_close(shown.0, timing, start(index) + PIECE / 2.0);
        let mut parts = Vec::new();
        let mut index = 0;
        while index < heard.len() {
            let first = index;
            while index < heard.len() && differs(index) {
                index += 1;
            }
            if first == index {
                index += 1;
                continue;
            }
            let time = start(first)..start(index - 1) + PIECE;
            // The last one goes on where nothing was heard yet.
            let is_passed = time.end <= viewer && index < heard.len();
            let counts = (first..index).find(|index| viewer - start(*index) <= STILL_COUNTS);
            let gain = counts.and_then(|first| self.gain(shown, timing, first..index));
            let stays = !is_passed && gain.is_some_and(|gain| gain < WORTH_A_MOVE);
            parts.push((time, stays));
        }
        parts
    }

    /// A timing with the parts of the one on screen in which the lines should not move for it. With the one on screen comes
    /// what was saved of it at another time.
    pub fn settled(
        &self,
        (shown, saved): (&[Segment], &[Segment]),
        timing: &[Segment],
        viewer: f64,
    ) -> Vec<Segment> {
        let parts = self.parts((shown, saved), timing, viewer);
        let heard = self.speeds.first().map_or(&[][..], |speed| &speed.heard);
        let starts = heard.iter().map(|heard| f64::from(heard.number) * PIECE);
        let pieces: Vec<Range<f64>> = starts.map(|start| start..start + PIECE).collect();
        let is_here = pieces.iter().any(|piece| piece.contains(&viewer));
        let end = pieces.last().map_or(0.0, |piece| piece.end);
        let is_in_a_part = |piece: &&Range<f64>| {
            let mut parts = parts.iter();
            parts.any(|part| part.0.contains(&piece.start))
        };
        let same: Vec<_> = pieces.iter().filter(|piece| !is_in_a_part(piece)).collect();
        let stays = |time: f64| {
            let far = |part: &Range<f64>| (part.start - time).max(time - part.end).max(0.0);
            let nearest = parts.iter().min_by(|a, b| far(&a.0).total_cmp(&far(&b.0)));
            // Far from a part, what was heard where the two say the same counts more. What was known behind all that
            // was heard stays, and before that the new one knows better where a step is.
            let same = same.iter().map(|piece| far(piece)).fold(f64::MAX, f64::min);
            let nearest = nearest.filter(|part| far(&part.0) <= same.max(PIECE));
            nearest.map_or(is_here && time >= end, |part| part.1) && !is_close(shown, timing, time)
        };
        let mut borders: Vec<f64> = shown.iter().chain(timing).map(|one| one.from).collect();
        borders.extend(parts.iter().flat_map(|part| [part.0.start, part.0.end]));
        borders.sort_by(f64::total_cmp);
        borders.dedup();
        let mut result: Vec<Segment> = Vec::new();
        for (index, from) in borders.iter().enumerate() {
            let until = borders.get(index + 1).map_or(from + PIECE, |until| *until);
            let all = if stays((from + until) / 2.0) {
                shown
            } else {
                timing
            };
            go_on(&mut result, all, *from);
        }
        result
    }

    /// A timing with its steps where an earlier one has the same ones, unless what was heard between the two places says
    /// otherwise. Nobody talks there, or nobody heard it yet, and then the voices only know that the step is around there.
    pub fn with_known_steps(
        &self,
        sound: &Sound,
        earlier: &[Segment],
        now: &[Segment],
    ) -> Vec<Segment> {
        let end =
            |all: &[Segment], index: usize| all.get(index + 1).map_or(f64::MAX, |one| one.from);
        let mut result = now.to_vec();
        for index in 1..now.len() {
            let (before, after) = (now[index - 1], now[index]);
            let is_same = |at: &usize| {
                let (old, new) = (earlier[at - 1], earlier[*at]);
                let far = [old.offset - before.offset, new.offset - after.offset];
                let is_near = |far: f64| far.abs() <= SMALL_MOVE;
                [before, new, after].iter().all(|one| one.rate == old.rate)
                    && is_near(far[0])
                    && is_near(far[1])
                    && is_near(far[0] - far[1])
            };
            let far = |at: &usize| (earlier[*at].from - after.from).abs();
            let same = (1..earlier.len()).filter(is_same);
            let Some(at) = same.min_by(|a, b| far(a).total_cmp(&far(b))) else {
                continue;
            };
            let known = earlier[at].from;
            let (low, high) = (known.min(after.from), known.max(after.from));
            // With another step of the earlier one around the two places, it says more than that this one is elsewhere.
            let is_alone = (at == 1 || earlier[at - 1].from <= low - PIECE)
                && end(earlier, at) >= high + PIECE
                && result[index - 1].from < low
                && end(now, index) > high;
            // What fits a whole piece was weighed with more care than here.
            let is_open = sound
                .only_heard(low, high)
                .is_some_and(|heard| heard < PIECE);
            let (said, instead) = if known < after.from {
                (before.offset, after.offset)
            } else {
                (after.offset, before.offset)
            };
            let says = |offset: f64| self.says_between(sound, (low, high), (after.rate, offset));
            if is_alone && is_open && says(said) - says(instead) < WORTH_A_MOVE {
                result[index].from = known;
            }
        }
        result
    }

    /// What the voices say about the lines that come between two times of the video with an offset, as a natural logarithm.
    fn says_between(
        &self,
        sound: &Sound,
        (low, high): (f64, f64),
        (rate, offset): (f64, f64),
    ) -> f64 {
        let Some(speed) = self.speeds.iter().find(|speed| speed.rate == rate) else {
            return 0.0;
        };
        let line_at = |time: f64| {
            self.lines
                .partition_point(|line| line.start * rate + offset < time)
        };
        let lines = &speed.lines[line_at(low)..line_at(high)];
        // The last line can go on in the next piece.
        let pieces = sound
            .0
            .range((low / PIECE) as u32..=(high / PIECE) as u32 + 1);
        let says = pieces.map(|(number, piece)| piece.says(*number, lines, &[moments(offset)])[0]);
        says.map(f64::from).sum()
    }

    /// The time in the video at which the offset changes, close to the start of a piece and after the change before it.
    fn change(
        &self,
        sound: &Sound,
        (rate, borders): (f64, &[Borders]),
        (before, after): (f64, f64),
        (number, earliest): (u32, f64),
    ) -> f64 {
        let border = f64::from(number) * PIECE;
        let (low, high) = ((border - PIECE).max(earliest), border + PIECE);
        let mut lines = Vec::new();
        // How many more lines were there with the old offset than with the new one.
        let mut ahead = 0;
        for (offset, sign) in [(before, 1.0), (after, -1.0)] {
            let time = |line: &Line| line.start * rate + offset;
            let first = self.lines.partition_point(|line| time(line) < low);
            let last = self.lines.partition_point(|line| time(line) < high);
            ahead += sign as i32 * first as i32;
            for (line, borders) in self.lines.iter().zip(borders).take(last).skip(first) {
                let pieces = sound.0.range(number - 1..=number);
                let says = |(number, piece): (&u32, &Piece)| {
                    piece.says(*number, std::slice::from_ref(borders), &[moments(offset)])[0]
                };
                lines.push((
                    time(line),
                    sign * pieces.map(says).sum::<f32>(),
                    sign as i32,
                ));
            }
        }
        lines.sort_by(|a, b| a.0.total_cmp(&b.0));
        // The change is between two lines, where the ones before it with the old offset and the ones after it with the
        // new one fit best. Where nobody talks, it is as close to the border as it can be. After a small step no line is
        // there twice, and none is missing, so the change is not between the two times of the same line.
        let is_small = (after - before).abs() < SMALL_CHANGE;
        let (mut sum, mut best) = (0.0, (f32::MIN, border));
        let ends = lines.iter().map(|line| line.0).chain([high]);
        let starts = std::iter::once((low, 0.0, 0)).chain(lines.iter().copied());
        for ((start, says, line), end) in starts.zip(ends) {
            sum += says;
            ahead += line;
            // Lines of both start here together, so nothing is between them.
            if end - start < 0.1 || is_small && ahead != 0 {
                continue;
            }
            let at = border.min(end - 0.05).max(start + 0.05);
            let is_closer = (at - border).abs() < (best.1 - border).abs();
            if sum > best.0 || sum == best.0 && is_closer {
                best = (sum, at);
            }
        }
        best.1
    }
}

/// The parts of a video, as long as a piece, that tell the most about the timing of a subtitle, by its lines alone: talk
/// with pauses that come nowhere else like this. The best one first. Only the time between `from` and `to` counts.
pub fn telling(cues: &[Cue], from: f64, to: f64) -> Vec<f64> {
    let lines = lines(cues);
    let borders: Vec<Borders> = lines.iter().map(|line| line.borders(1.0)).collect();
    let steps = (TOLD_APART / STEP) as i32;
    let offsets = (-steps..=steps).map(|step| moments(f64::from(step) * STEP));
    let offsets: Vec<i32> = offsets.collect();
    let numbers = (from / PIECE).ceil() as u32..(to / PIECE) as u32;
    let mut pieces: Vec<(f32, f64)> = numbers
        .map(|number| {
            let start = f64::from(number) * PIECE;
            let at = |time: f64| (((time - start) / HOP).max(0.0) as usize).min(MOMENTS);
            // What somebody would hear who talks exactly when the lines say it.
            let mut piece = Piece::empty();
            piece.scores.fill(0.05);
            for line in &lines {
                piece.scores[at(line.start)..at(line.talk)].fill(0.95);
            }
            piece.add_up();
            let says = piece.says(number, &borders, &offsets);
            let right = says[steps as usize];
            let all: f32 = says.iter().map(|says| (says - right).exp()).sum();
            (-all.ln(), start)
        })
        .collect();
    pieces.sort_by(|a, b| b.0.total_cmp(&a.0));
    pieces.into_iter().map(|piece| piece.1).collect()
}

/// What the lines inside the file say about a timing, as a natural logarithm.
fn seen(sound: &Sound, marks: &Marks, segments: &[Segment]) -> f64 {
    let pieces = sound.0.iter().filter(|(_, piece)| !piece.passed.is_empty());
    let says = pieces.map(|(number, piece)| {
        let middle = (f64::from(*number) + 0.5) * PIECE;
        let next = segments.partition_point(|segment| segment.from <= middle);
        let offset = segments.get(next.max(1) - 1).map_or(0.0, |one| one.offset);
        f64::from(piece.compare(*number, marks, &[moments(offset)])[0])
    });
    says.sum()
}

/// The offset close to one in moments that fits some pieces best, in seconds, and how much better it fits them, as a
/// natural logarithm.
fn exact(
    sound: &Sound,
    lines: (&[Borders], &Marks),
    numbers: RangeInclusive<u32>,
    offset: i32,
) -> Option<(f64, f64)> {
    let near: Vec<i32> = (offset - NEARBY..=offset + NEARBY).collect();
    let mut total = vec![0.0; near.len()];
    for (number, piece) in sound.0.range(numbers) {
        let says = piece.says_all(*number, lines, &near);
        total
            .iter_mut()
            .zip(says)
            .for_each(|(total, says)| *total += says);
    }
    let best = near.iter().zip(&total).max_by(|a, b| a.1.total_cmp(b.1));
    best.map(|(offset, says)| {
        let more = says - total[NEARBY as usize];
        (f64::from(*offset) * HOP, f64::from(more))
    })
}

/// How far the exact offset can be from its step, in moments.
const NEARBY: i32 = 10;

/// Two places of a subtitle that are further from each other than this are not taken for each other, in seconds.
const TOLD_APART: f64 = 200.0;

/// How far from right a timing can be that did not come from the voices, in seconds.
const ASIDE: f64 = 1.5;
/// Most of those are right, up to a tenth of a second.
const USUAL_ERROR: f64 = 0.1;
/// Nobody notices a difference like this one, and the voices alone cannot tell it for sure either.
const UNNOTICED: f64 = 0.2;
/// The timing stays as it is when the chance that it is right is at least this.
const DOUBTFUL: f64 = 0.1;

/// How much later lines that something else brought into time have to be, after everything that was heard. Zero as long
/// as the voices do not clearly say something else. `doubt` is the chance that they are wrong before anything is heard.
pub fn correction(cues: &[Cue], sound: &Sound, doubt: f64) -> f64 {
    // A line at the edge of what was heard would say something only because it comes and goes.
    let is_heard = |cue: &&Cue| {
        let (from, to) = (cue.start - 2.0 * ASIDE, cue.end + 2.0 * ASIDE);
        sound.missing(from, to).is_none()
    };
    let cues: Vec<Cue> = cues.iter().filter(is_heard).copied().collect();
    let lines: Vec<Borders> = lines(&cues).iter().map(|line| line.borders(1.0)).collect();
    let offsets: Vec<i32> = (moments(-ASIDE)..=moments(ASIDE)).collect();
    let seconds = |offset: i32| f64::from(offset) * HOP;
    let mut says: Vec<f64> = offsets
        .iter()
        .map(|offset| {
            let usual = (-seconds(*offset).abs() / USUAL_ERROR).exp() * HOP / (2.0 * USUAL_ERROR);
            ((1.0 - doubt) * usual + doubt / offsets.len() as f64).ln()
        })
        .collect();
    for (number, piece) in &sound.0 {
        let said = piece.says(*number, &lines, &offsets);
        let most = said.iter().copied().fold(f32::MIN, f32::max);
        let chances = said.iter().map(|said| f64::from((said - most).exp()));
        let usual = chances.clone().sum::<f64>() / offsets.len() as f64;
        let strange = f64::from(STRANGE);
        let chances = chances.map(|chance| chance * (1.0 - strange) + usual * strange);
        says.iter_mut()
            .zip(chances)
            .for_each(|(says, chance)| *says += chance.ln());
    }
    let most = says.iter().copied().fold(f64::MIN, f64::max);
    let mut chances: Vec<f64> = says.iter().map(|says| (says - most).exp()).collect();
    let sum: f64 = chances.iter().sum();
    chances.iter_mut().for_each(|chance| *chance /= sum);
    let all = || offsets.iter().zip(&chances);
    let is_right = |offset: &i32| seconds(*offset).abs() <= UNNOTICED;
    let stays: f64 = all().filter(|one| is_right(one.0)).map(|one| one.1).sum();
    if stays >= DOUBTFUL {
        return 0.0;
    }
    // The middle of the chances around the best one is steadier than the best one.
    let Some((best, _)) = all().max_by(|a, b| a.1.total_cmp(b.1)) else {
        return 0.0;
    };
    let near = || all().filter(|one| seconds(one.0 - best).abs() <= UNNOTICED);
    let sum: f64 = near().map(|one| one.1).sum();
    near().map(|one| seconds(*one.0) * one.1).sum::<f64>() / sum
}

/// Whether two timings put the same line on screen at a time of the video.
fn is_close(one: &[Segment], other: &[Segment], time: f64) -> bool {
    let line = |all: &[Segment]| {
        let next = all.partition_point(|one| one.from <= time);
        let segment = all.get(next.max(1) - 1)?;
        Some((time - segment.offset) / segment.rate)
    };
    let both = line(one).zip(line(other));
    both.is_some_and(|(one, other)| (one - other).abs() <= SMALL_MOVE)
}

/// A timing of an earlier time that heard more of the film, with the one of now where the film was heard. Between those
/// parts the earlier one still knows more, as long as the two say the same next to it.
pub fn joined(earlier: &[Segment], now: &[Segment], sound: &Sound) -> Vec<Segment> {
    let heard: Vec<u32> = sound.0.keys().copied().collect();
    let Some(first) = heard.first() else {
        return earlier.to_vec();
    };
    let is_heard = |number: u32| heard.binary_search(&number).is_ok();
    let middle = |number: u32| (f64::from(number) + 0.5) * PIECE;
    let mut borders: Vec<f64> = earlier.iter().chain(now).map(|one| one.from).collect();
    let edges = heard.iter().flat_map(|number| [*number, number + 1]);
    borders.extend(edges.map(|number| f64::from(number) * PIECE));
    borders.push(0.0);
    borders.sort_by(f64::total_cmp);
    borders.dedup();
    let mut is_right = is_close(earlier, now, middle(*first));
    let mut result: Vec<Segment> = Vec::new();
    for from in borders {
        let number = (from / PIECE) as u32;
        let is_now = is_heard(number);
        if is_now {
            is_right = is_close(earlier, now, middle(number));
        }
        let all = if is_now || !is_right { now } else { earlier };
        go_on(&mut result, all, from);
    }
    result
}

/// Goes on with a timing from a time of the video on.
fn go_on(result: &mut Vec<Segment>, timing: &[Segment], from: f64) {
    let next = timing.partition_point(|one| one.from <= from);
    let Some(one) = timing.get(next.max(1) - 1) else {
        return;
    };
    let is_same = |last: &Segment| last.rate == one.rate && last.offset == one.offset;
    if !result.last().is_some_and(is_same) {
        result.push(Segment { from, ..*one });
    }
}

/// Lines that something else brought into time are moved in a part of the film only when the voices say that for so many
/// pieces in a row, each with this chance, and by at least so much, in seconds.
const CLEAR_PIECES: usize = 4;
const CLEAR: f64 = 0.98;
pub const CLEARLY_MOVED: f64 = 0.5;
/// So no part that they moved is shorter than this, in seconds.
pub const SHORTEST_PART: f64 = (CLEAR_PIECES - 1) as f64 * PIECE;

/// How much later a part comes when the voices say so much of it. Lines that are almost in time stay as they are, and when
/// they were moved already, that is only taken back when they are in time without it.
pub fn worth_a_step(said: f64, now: f64) -> f64 {
    let least = if now == 0.0 { CLEARLY_MOVED } else { UNNOTICED };
    if said.abs() >= least {
        said
    } else {
        0.0
    }
}

/// Where such lines clearly belong to another time in a part of the film: from which time on, and how much later. `timing`
/// is what the voices say about the lines as they are now. A step of zero ends a part.
pub fn steps(timing: &Timing) -> Vec<(f64, f64)> {
    let moved = |time: f64| {
        let next = timing.segments.partition_point(|one| one.from <= time);
        let segment = timing.segments.get(next.max(1) - 1)?;
        // Another speed is no step.
        (segment.rate == 1.0).then_some((segment.from, segment.offset))
    };
    let is_far = |one: f64, other: f64| (one - other).abs() >= CLEARLY_MOVED;
    let mut steps: Vec<(f64, f64)> = Vec::new();
    let mut run: Vec<(f64, f64, f64, f64)> = Vec::new();
    for (time, chance) in &timing.chances {
        let Some((from, said)) = moved(time + PIECE / 2.0).filter(|_| *chance >= CLEAR) else {
            run.clear();
            continue;
        };
        let now = steps.last().map_or(0.0, |step| step.1);
        let later = worth_a_step(said, now);
        // The last pieces that agree with this one. In a slow drift the first ones are left behind.
        let same = run
            .iter()
            .rev()
            .take_while(|one| (one.2 - later).abs().min((one.3 - said).abs()) <= UNNOTICED);
        let same = same.count().min(CLEAR_PIECES - 1);
        run.drain(..run.len() - same);
        run.push((*time, from, later, said));
        // Almost in time is no reason to go back when what is there now is closer to one of them still.
        let is_better =
            |one: &(f64, f64, f64, f64)| (one.3 - now).abs() - (one.3 - later).abs() >= UNNOTICED;
        if run.len() == CLEAR_PIECES && is_far(later, now) && run.iter().all(is_better) {
            let from = run.iter().map(|one| one.1).fold(f64::MAX, f64::min);
            // It began with the first of them at the latest, or the whole film is like that.
            let is_whole = timing.segments.first().is_some_and(|one| one.from == from);
            let earliest = run[0].0 - PIECE;
            steps.push((if is_whole { 0.0 } else { from.max(earliest) }, later));
        }
    }
    steps
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use crate::stremio_app::subtitle_sync::align::shown;

    /// A film in which people talk now and then, and the lines of it.
    pub(in super::super) fn film(seconds: f64) -> (Voices, Vec<Cue>) {
        let mut seed = 11u32;
        let mut random = || {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            f64::from(seed >> 16) / 65536.0
        };
        let mut scores = vec![0.05; (seconds / HOP) as usize];
        let mut cues = Vec::new();
        let mut time = 3.0;
        while time < seconds - 5.0 {
            let length = 1.0 + 3.0 * random();
            cues.push(Cue::new(time, time + length));
            let (from, to) = (time / HOP, (time + length * 0.75) / HOP);
            scores[from as usize..to as usize]
                .iter_mut()
                .for_each(|score| *score = 0.95);
            time += length + 0.3 + 5.0 * random() * random();
        }
        (Voices { start: 0.0, scores }, cues)
    }

    pub(in super::super) fn hear(voices: &Voices, from: f64, to: f64) -> Sound {
        let mut sound = Sound::default();
        sound.add(&Voices {
            start: from,
            scores: voices.scores[(from / HOP) as usize..(to / HOP) as usize].to_vec(),
        });
        sound
    }

    fn change(cues: &[Cue], change: impl Fn(f64) -> f64) -> Vec<Cue> {
        let cues = cues.iter();
        cues.map(|cue| Cue::new(change(cue.start), change(cue.end)))
            .collect()
    }

    /// How far a line that starts at this time of the subtitle is from where it belongs.
    fn error(timing: &Timing, start: f64, right: f64) -> f64 {
        let shown = shown(&timing.segments, start).map(|at| (at - right).abs());
        shown.fold(f64::INFINITY, f64::min)
    }

    #[test]
    fn finds_an_offset_in_a_minute_and_a_half() {
        let (voices, cues) = film(600.0);
        for offset in [0.0, 2.7, -14.2, 63.0] {
            let subtitle = change(&cues, |time| time - offset);
            let timing = Match::new(&subtitle, 120.0)
                .fit(&hear(&voices, 120.0, 210.0))
                .unwrap();
            assert!(
                timing.chance(150.0) > 0.9,
                "{offset}: {}",
                timing.chance(150.0)
            );
            assert!(
                error(&timing, 150.0 - offset, 150.0) < 0.2,
                "{offset}: {:?}",
                timing.segments
            );
        }
    }

    #[test]
    fn corrects_lines_only_when_the_voices_are_clear() {
        let (voices, cues) = film(900.0);
        let later = |seconds: f64| change(&cues, |time| time + seconds);
        let long = hear(&voices, 0.0, 600.0);
        let timing = Match::new(&cues, 120.0).fit(&long).unwrap();
        let right = timing.segments[0].offset;
        for wrong in [0.0, 0.1, -0.1] {
            assert_eq!(correction(&later(right + wrong), &long, 0.3), 0.0);
        }
        for wrong in [0.6, -0.8, 1.2] {
            assert_eq!(
                correction(&later(right + wrong), &Sound::default(), 0.7),
                0.0
            );
            let found = correction(&later(right + wrong), &long, 0.3);
            assert!((found + wrong).abs() < 0.1, "{}: {}", wrong, found);
        }
        // Lines of another place fit nothing, and nothing is made of that.
        let elsewhere = correction(&later(47.0), &long, 0.3);
        assert!(elsewhere.abs() <= ASIDE + 0.01, "{}", elsewhere);
    }

    #[test]
    fn finds_another_speed() {
        const SPEED: f64 = 25.0 * 1001.0 / 24_000.0;
        let (voices, cues) = film(900.0);
        let subtitle = change(&cues, |time| time / SPEED);
        let timing = Match::new(&subtitle, 120.0)
            .fit(&hear(&voices, 0.0, 600.0))
            .unwrap();
        assert!((timing.segments[0].rate - SPEED).abs() < 1e-6);
        assert!(error(&timing, 500.0 / SPEED, 500.0) < 0.2);
    }

    #[test]
    fn follows_a_change_in_the_middle() {
        let (voices, cues) = film(1200.0);
        // This version of the film has 20 seconds less after ten minutes.
        let subtitle: Vec<Cue> = cues
            .iter()
            .filter(|cue| cue.end < 600.0 || cue.start > 620.0)
            .map(|cue| {
                let earlier = if cue.start > 610.0 { 20.0 } else { 0.0 };
                Cue::new(cue.start - earlier, cue.end - earlier)
            })
            .collect();
        let mut matching = Match::new(&subtitle, 120.0);
        let sound = hear(&voices, 0.0, 1190.0);
        let timing = matching.fit(&sound).unwrap();
        assert_eq!(timing.segments.len(), 2, "{:?}", timing.segments);
        assert!(error(&timing, 300.0, 300.0) < 0.2);
        assert!(error(&timing, 880.0, 900.0) < 0.2);
        let last = cues.iter().rfind(|cue| cue.end < 600.0).unwrap().start;
        let next = cues.iter().find(|cue| cue.start > 620.0).unwrap().start;
        assert!(
            (last..=next).contains(&timing.segments[1].from),
            "{last} {next} {:?}",
            timing.segments
        );
        // What is known already does not change the answer.
        assert_eq!(matching.fit(&sound).unwrap().segments, timing.segments);
    }

    /// The lines of a film in a subtitle, where they come later than in the film by what is given for their time.
    fn late(cues: &[Cue], by: impl Fn(f64) -> f64) -> Vec<Cue> {
        let late = |cue: &Cue| Cue::new(cue.start + by(cue.start), cue.end + by(cue.start));
        cues.iter().map(late).collect()
    }

    /// How many of the lines are more than 0.15 seconds from their time. Every one is there, and only once.
    fn wrong(timing: &Timing, cues: &[Cue], subtitle: &[Cue]) -> f64 {
        for line in subtitle {
            let times: Vec<f64> = shown(&timing.segments, line.start).collect();
            assert_eq!(times.len(), 1, "{} {times:?}", line.start);
        }
        let is_wrong = |(right, line): &(&Cue, &Cue)| {
            let mut shown = shown(&timing.segments, line.start);
            !shown.any(|at| (at - right.start).abs() < 0.15)
        };
        cues.iter().zip(subtitle).filter(is_wrong).count() as f64 / cues.len() as f64
    }

    #[test]
    fn lines_that_touch_each_other_still_tell_when_they_start() {
        let (voices, cues) = film(300.0);
        // For television, every line stays until the next one comes.
        let ends = cues.iter().skip(1).map(|cue| cue.start - 0.002);
        let ends: Vec<f64> = ends.chain([300.0]).collect();
        let touching = cues.iter().zip(ends).map(|(cue, end)| Cue {
            length: 14 * (cue.end - cue.start) as u32,
            ..Cue::new(cue.start - 3.2, end - 3.2)
        });
        let touching: Vec<Cue> = touching.filter(|cue| cue.start >= 0.0).collect();
        assert_eq!(lines(&touching).len(), touching.len());
        let sound = hear(&voices, 0.0, 90.0);
        let timing = Match::new(&touching, 400.0).fit(&sound).unwrap();
        assert!(timing.is_sure(60.0));
        assert!(error(&timing, touching[9].start, touching[9].start + 3.2) < 0.15);
    }

    #[test]
    fn two_who_talk_at_once_are_one_line() {
        let together = [Cue::new(5.0, 7.0), Cue::new(5.05, 9.0), Cue::new(8.0, 10.0)];
        let lines = lines(&together);
        let times: Vec<_> = lines.iter().map(|line| (line.start, line.end)).collect();
        // The one after them starts while they are still there, and takes their place.
        assert_eq!(times, [(5.0, 8.0), (8.0, 10.0)]);
    }

    #[test]
    fn another_timing_has_to_be_clearly_better_than_the_one_on_screen() {
        let (voices, cues) = film(900.0);
        let mut matching = Match::new(&cues, 60.0);
        let timing = matching.fit(&hear(&voices, 0.0, 600.0)).unwrap().segments;
        let moved = |offset: f64| {
            let one = Segment {
                from: 0.0,
                rate: 1.0,
                offset,
            };
            vec![one]
        };
        let is_worth_a_move = |matching: &Match, shown: &[Segment], timing: &[Segment], viewer| {
            matching.settled((shown, &[]), timing, viewer) == timing
        };
        // A wrong one goes and does not come back, and one that is only a little less exact is no other one.
        assert!(is_worth_a_move(&matching, &moved(1.5), &timing, 0.0));
        assert!(!is_worth_a_move(&matching, &timing, &moved(1.5), 0.0));
        assert!(is_worth_a_move(&matching, &timing, &moved(0.1), 0.0));
        // What the viewer passed already says nothing about what comes.
        let half = [
            moved(1.5)[0],
            Segment {
                from: 300.0,
                ..timing[0]
            },
        ];
        assert!(is_worth_a_move(&matching, &half, &timing, 100.0));
        assert!(is_worth_a_move(&matching, &half, &moved(0.05), 330.0));
        // Since they differ it still counts, and the viewer can be past all that was heard.
        let late = |offset: f64| {
            let later = Segment {
                from: 540.0,
                rate: 1.0,
                offset,
            };
            vec![timing[0], later]
        };
        for viewer in [560.0, 590.0, 600.0] {
            assert!(!is_worth_a_move(&matching, &timing, &late(1.5), viewer));
            assert!(is_worth_a_move(&matching, &late(1.5), &timing, viewer));
        }
        // Far from everything that was heard there is nothing to compare.
        assert!(is_worth_a_move(&matching, &timing, &moved(1.5), 2000.0));
        // Nothing is known about a speed that is out.
        let slow = [Segment {
            rate: 0.9,
            ..timing[0]
        }];
        assert!(is_worth_a_move(&matching, &slow, &timing, 0.0));
    }

    #[test]
    fn a_part_that_is_right_already_does_not_move_with_another_one() {
        let (voices, cues) = film(900.0);
        let mut matching = Match::new(&cues, 60.0);
        let timing = matching.fit(&hear(&voices, 0.0, 600.0)).unwrap().segments;
        let right = timing[0].offset;
        let steps = |all: &[(f64, f64)]| -> Vec<Segment> {
            let one = |&(from, late): &(f64, f64)| Segment {
                from,
                rate: 1.0,
                offset: right + late,
            };
            all.iter().map(one).collect()
        };
        // The one on screen is wrong here, and the new one far away: only this part moves.
        let shown = steps(&[(0.0, 1.5), (300.0, 0.0)]);
        let new = steps(&[(0.0, 0.0), (510.0, 1.5)]);
        let settled = matching.settled((&shown, &[]), &new, 0.0);
        assert_eq!(settled, steps(&[(0.0, 0.0)]));
        // And the other way round.
        let settled = matching.settled((&new, &[]), &shown, 0.0);
        assert_eq!(settled, steps(&[(0.0, 0.0)]));
        // Where nothing was heard it goes on like the last part that was.
        let settled = matching.settled((&steps(&[(0.0, 0.0)]), &[]), &new, 0.0);
        assert_eq!(settled, steps(&[(0.0, 0.0)]));
    }

    #[test]
    fn a_step_that_was_saved_needs_no_proof_again() {
        let (voices, cues) = film(900.0);
        let mut matching = Match::new(&cues, 60.0);
        // The first seconds of a piece say little about a step in it.
        let sound = hear(&voices, 210.0, 303.0);
        let timing = matching.fit(&sound).unwrap().segments;
        let step = Segment {
            from: 300.0,
            offset: timing[0].offset + 0.4,
            ..timing[0]
        };
        let shown = [timing[0], step];
        assert_eq!(matching.settled((&shown, &shown), &timing, 250.0), shown);
        assert_eq!(matching.settled((&shown, &[]), &timing, 250.0), timing);
        // The part before it became a little more exact since then.
        let mut saved = shown;
        saved[0].offset += 0.03;
        assert_eq!(matching.settled((&shown, &saved), &timing, 250.0), shown);
    }

    #[test]
    fn a_step_goes_to_its_place_when_what_is_before_it_was_heard_too() {
        let (voices, cues) = film(900.0);
        let mut matching = Match::new(&cues, 60.0);
        let right = matching.fit(&hear(&voices, 0.0, 600.0)).unwrap().segments[0].offset;
        let one = |from: f64, late: f64| Segment {
            from,
            rate: 1.0,
            offset: right + late,
        };
        // Both say the same in the middle of every piece, and only one of them knows where it begins.
        let (shown, timing) = (
            [one(0.0, 0.0), one(300.0, 5.0)],
            [one(0.0, 0.0), one(290.0, 5.0)],
        );
        assert_eq!(matching.settled((&shown, &[]), &timing, 200.0), timing);
        // Behind all that was heard, what was known stays.
        let (shown, timing) = ([one(0.0, 0.0), one(700.0, 5.0)], [one(0.0, 0.0)]);
        assert_eq!(matching.settled((&shown, &shown), &timing, 200.0), shown);
    }

    #[test]
    fn a_gap_between_two_parts_that_were_heard_follows_them() {
        let (voices, cues) = film(3600.0);
        let mut matching = Match::new(&cues, 60.0);
        let mut sound = hear(&voices, 0.0, 1010.0);
        for (from, to) in [(1500.0, 1530.0), (3000.0, 3060.0)] {
            sound.add(&Voices {
                start: from,
                scores: voices.scores[(from / HOP) as usize..(to / HOP) as usize].to_vec(),
            });
        }
        let right = matching.fit(&sound).unwrap().segments[0].offset;
        let one = |from: f64, late: f64| Segment {
            from,
            rate: 1.0,
            offset: right + late,
        };
        // The viewer jumped far ahead and came back, so where it began was a guess.
        let shown = [one(0.0, -5.0), one(3010.0, 0.0)];
        let timing = [one(0.0, -5.0), one(1500.0, 0.0)];
        assert_eq!(matching.settled((&shown, &[]), &timing, 1515.0), timing);
    }

    #[test]
    fn a_saved_speed_is_known_again() {
        for (rate, _) in SPEEDS {
            let text = serde_json::to_string(&rate).unwrap();
            let again: f64 = serde_json::from_str(&text).unwrap();
            assert_eq!(usual_speed(again), rate, "{text}");
            assert_eq!(usual_speed(rate * (1.0 + 1e-15)), rate);
        }
        assert_eq!(usual_speed(1.0005), 1.0005);
    }

    #[test]
    fn what_was_saved_far_away_stays_when_a_part_here_moves() {
        let (voices, cues) = film(900.0);
        let mut matching = Match::new(&cues, 60.0);
        let timing = matching.fit(&hear(&voices, 0.0, 360.0)).unwrap().segments;
        let one = |from: f64, late: f64| Segment {
            from,
            rate: 1.0,
            offset: timing[0].offset + late,
        };
        // It was wrong in one part that the viewer passed, and knows a step that nobody heard yet.
        let shown = [
            one(0.0, 0.0),
            one(30.0, 1.0),
            one(60.0, 0.0),
            one(700.0, 1.5),
        ];
        let settled = matching.settled((&shown, &shown), &timing, 300.0);
        assert_eq!(settled, [one(0.0, 0.0), one(700.0, 1.5)]);
    }

    #[test]
    fn what_an_earlier_time_heard_stays_where_nothing_is_heard_now() {
        let (voices, _) = film(900.0);
        let one = |from: f64, offset: f64| Segment {
            from,
            rate: 1.0,
            offset,
        };
        let earlier = [one(0.0, 1.0), one(300.0, 2.0), one(700.0, 5.0)];
        let at = |all: &[Segment], time: f64| {
            all[all.partition_point(|one| one.from <= time).max(1) - 1].offset
        };
        // The same as before where it is heard now, so the rest is right too.
        let sound = hear(&voices, 0.0, 90.0);
        assert_eq!(joined(&earlier, &[one(0.0, 1.0)], &sound), earlier);
        // It is another one here, so nobody knows what the rest was worth.
        let all = joined(&earlier, &[one(0.0, 3.0)], &sound);
        assert_eq!(all, [one(0.0, 3.0)]);
        // A part in the middle that has to be another one, and the film is as it was again after it.
        let mut sound = hear(&voices, 0.0, 60.0);
        sound.add(&Voices {
            start: 360.0,
            scores: voices.scores[(360.0 / HOP) as usize..(600.0 / HOP) as usize].to_vec(),
        });
        let now = [one(0.0, 1.0), one(360.0, 2.5), one(480.0, 2.0)];
        let all = joined(&earlier, &now, &sound);
        for (time, offset) in [
            (30.0, 1.0),
            (320.0, 2.0),
            (400.0, 2.5),
            (550.0, 2.0),
            (800.0, 5.0),
        ] {
            assert_eq!(at(&all, time), offset, "{}", time);
        }
        assert_eq!(joined(&earlier, &now, &Sound::default()), earlier);
    }

    #[test]
    fn a_step_goes_where_it_was_before_unless_the_voices_say_no() {
        let (voices, cues) = film(900.0);
        let mut seed = 7u32;
        let mut random = |from: f64, to: f64| {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            from + f64::from(seed >> 16) / 65536.0 * (to - from)
        };
        let timing = |step: f64| {
            let one = |from: f64, offset: f64| Segment {
                from,
                rate: 1.0,
                offset,
            };
            vec![one(0.0, -1.0), one(step, 1.0)]
        };
        let (mut stays, mut moves) = (0, 0);
        for _ in 0..400 {
            // Between two lines, like the end of a scene.
            let index = cues.partition_point(|cue| cue.start < random(250.0, 650.0));
            let step = (cues[index - 1].end + cues[index].start) / 2.0;
            let lines = change(&cues, |time| time + if time < step { 1.0 } else { -1.0 });
            let matching = Match::new(&lines, 60.0);
            let start = random(200.0, 600.0);
            let sound = hear(&voices, start, start + random(20.0, 200.0));
            let (right, other) = (timing(step), timing(step + random(-60.0, 60.0)));
            // What is known is right, so nobody can hear anything against it. Less than a second is only a part of a line.
            let (low, high) = (step.min(other[1].from), step.max(other[1].from));
            let is_open = sound.only_heard(low, high).unwrap() < PIECE;
            if high - low > 1.0 {
                let all = matching.with_known_steps(&sound, &right, &other);
                assert_eq!(&all, if is_open { &right } else { &other });
            }
            // It is wrong, and somebody says so between the two places.
            let all = matching.with_known_steps(&sound, &other, &right);
            let is_said = |cue: &&Cue| {
                cue.start > low + 2.0
                    && cue.end < high - 2.0
                    && sound.missing(cue.start - 2.0, cue.end + 2.0).is_none()
            };
            if cues.iter().filter(is_said).count() > 0 {
                assert_eq!(all, right);
                stays += 1;
            } else {
                assert!(all == right || all == other);
                moves += usize::from(all == other);
            }
        }
        assert!(stays > 50 && moves > 50, "{} {}", stays, moves);
    }

    #[test]
    fn only_the_same_step_is_a_known_one() {
        let (voices, cues) = film(900.0);
        let one = |from: f64, rate: f64, offset: f64| Segment { from, rate, offset };
        let matching = Match::new(&cues, 60.0);
        // Nothing is heard there, so the voices have nothing against any of them.
        let sound = hear(&voices, 0.0, 90.0);
        let now = [one(0.0, 1.0, 0.0), one(630.0, 1.0, 2.0)];
        let step = |earlier: &[Segment]| matching.with_known_steps(&sound, earlier, &now)[1].from;
        assert_eq!(step(&[one(0.0, 1.0, 0.1), one(603.0, 1.0, 1.9)]), 603.0);
        for earlier in [
            vec![one(0.0, 1.0, 0.0)],
            vec![one(0.0, 1.0, 1.0), one(603.0, 1.0, 2.0)],
            vec![one(0.0, 1.0, 0.2), one(603.0, 1.0, 1.8)],
            vec![one(0.0, 1.001, 0.0), one(603.0, 1.001, 2.0)],
            // It goes back before the place of the other one, or soon after it.
            vec![
                one(0.0, 1.0, 0.0),
                one(603.0, 1.0, 2.0),
                one(645.0, 1.0, 0.0),
            ],
            vec![
                one(0.0, 1.0, 0.0),
                one(603.0, 1.0, 2.0),
                one(610.0, 1.0, 0.0),
            ],
            vec![
                one(0.0, 1.0, 5.0),
                one(640.0, 1.0, 0.0),
                one(660.0, 1.0, 2.0),
            ],
        ] {
            assert_eq!(step(&earlier), 630.0, "{:?}", earlier);
        }
        // Lines inside the file passed there, and they know it better.
        let mut sound = hear(&voices, 0.0, 90.0);
        let earlier = [one(0.0, 1.0, 0.0), one(603.0, 1.0, 2.0)];
        let mut silent = Piece::empty();
        silent.add_up();
        sound.0.insert(20, silent);
        let step = |sound: &Sound| matching.with_known_steps(sound, &earlier, &now)[1].from;
        assert_eq!(step(&sound), 603.0);
        let passed = Says {
            shows: Vec::new(),
            clears: Vec::new(),
        };
        sound
            .0
            .entry(20)
            .and_modify(|piece| piece.passed.push(passed));
        assert_eq!(step(&sound), 630.0);
    }

    #[test]
    fn a_step_at_the_border_of_clear_does_not_come_and_go() {
        let timing = |pieces: &[(f64, f64)]| Timing {
            segments: pieces
                .iter()
                .map(|&(from, offset)| Segment {
                    from,
                    rate: 1.0,
                    offset,
                })
                .collect(),
            chances: pieces.iter().map(|piece| (piece.0, 0.99)).collect(),
            fits: 0.0,
            seen: 0.0,
            belongs: Belongs::SURE,
        };
        let row = |offsets: &[f64]| -> Vec<(f64, f64)> {
            let pieces = offsets.iter().enumerate();
            pieces
                .map(|(index, offset)| (index as f64 * PIECE, *offset))
                .collect()
        };
        let clear = [0.0, 0.0, 0.0, 0.0, 0.52, 0.52, 0.52, 0.52];
        assert_eq!(steps(&timing(&row(&clear))), [(120.0, 0.52)]);
        // One piece that says a little less ends nothing.
        let mut long = clear.to_vec();
        long.extend([0.48, 0.52, 0.48, 0.52]);
        assert_eq!(steps(&timing(&row(&long))), [(120.0, 0.52)]);
        // What is there comes closer than the original would.
        let closer = [0.6, 0.6, 0.6, 0.6, 0.45, 0.45, 0.45, 0.45];
        assert_eq!(steps(&timing(&row(&closer))), [(0.0, 0.6)]);
        let one_other = [0.6, 0.6, 0.6, 0.6, 0.45, 0.45, 0.45, 0.05, 0.45, 0.45];
        assert_eq!(steps(&timing(&row(&one_other))), [(0.0, 0.6)]);
        let over = [0.6, 0.6, 0.6, 0.6, 0.05, 0.12, 0.05, 0.12];
        assert_eq!(steps(&timing(&row(&over))), [(0.0, 0.6), (120.0, 0.0)]);
        // It does not have to come back all the way.
        let less = [0.9, 0.9, 0.9, 0.9, 0.38, 0.38, 0.38, 0.38];
        assert_eq!(steps(&timing(&row(&less))), [(0.0, 0.9), (120.0, 0.38)]);
        // The pieces that were heard can be far apart, and it began with the first of them.
        let far = [
            (0.0, 0.0),
            (300.0, 2.0),
            (600.0, 2.0),
            (900.0, 2.0),
            (1200.0, 2.0),
        ];
        assert_eq!(steps(&timing(&far)), [(300.0, 2.0)]);
    }

    #[test]
    fn a_step_in_lines_that_were_in_time_has_to_be_clear_for_minutes() {
        let (voices, cues) = film(1500.0);
        let sound = hear(&voices, 0.0, 1500.0);
        let said =
            |lines: &[Cue], sound: &Sound| steps(&Match::new(lines, 30.0).fit(sound).unwrap());
        assert_eq!(said(&cues, &sound), []);
        // Nobody moves them for a little.
        assert_eq!(said(&late(&cues, |_| 0.3), &sound), []);
        let wrong = late(&cues, |time| if time < 700.0 { 0.0 } else { 2.0 });
        let found = said(&wrong, &sound);
        assert!(
            found.len() == 1 && (found[0].1 + 2.0).abs() < 0.15,
            "{:?}",
            found
        );
        assert!((660.0..740.0).contains(&found[0].0), "{:?}", found);
        // All of the film is late, and it begins with music.
        let sound_later = hear(&voices, 200.0, 1500.0);
        let found = said(&late(&cues, |_| 2.0), &sound_later);
        assert!(found.len() == 1 && found[0].0 == 0.0, "{:?}", found);
        // One minute after it is too little.
        assert_eq!(said(&wrong, &hear(&voices, 0.0, 760.0)), []);
        // A part in the middle ends again.
        let part = late(&cues, |time| {
            if (500.0..900.0).contains(&time) {
                2.0
            } else {
                0.0
            }
        });
        let found = said(&part, &sound);
        assert!(found.len() == 2 && found[1].1 == 0.0, "{:?}", found);
    }

    #[test]
    fn who_talks_on_during_a_short_line_is_still_heard_after_it() {
        let inside = lines(&[
            Cue::new(10.0, 18.0),
            Cue::new(12.0, 13.0),
            Cue::new(30.0, 31.0),
        ]);
        assert_eq!((inside[0].end, inside[1].start), (12.0, 12.0));
        assert_eq!((inside[1].talk, inside[1].end), (16.0, 18.0));
        // A sign that stays for minutes says nothing about the lines after it.
        let sign = lines(&[
            Cue::new(0.0, 900.0),
            Cue::new(12.0, 13.0),
            Cue::new(30.0, 31.0),
        ]);
        assert_eq!((sign[1].end, sign[2].end), (13.0, 31.0));
    }

    #[test]
    fn follows_a_step_as_soon_as_it_is_heard() {
        let (voices, cues) = film(400.0);
        // The rest of it was made for another release.
        for step in [-1.4, -0.7, 0.7, 1.4] {
            let later = |time: f64| if time < 240.0 { 0.0 } else { step };
            let subtitle = change(&cues, |time| time - later(time));
            // Only a dozen seconds of the new part were heard.
            let sound = hear(&voices, 0.0, 252.0);
            let timing = Match::new(&subtitle, 400.0).fit(&sound).unwrap();
            let after = cues.iter().zip(&subtitle);
            for (cue, line) in after.filter(|(cue, _)| (243.0..270.0).contains(&cue.start)) {
                let error = error(&timing, line.start, cue.start);
                assert!(error < 0.2, "{step} at {}: {error}", cue.start);
            }
        }
    }

    #[test]
    fn follows_a_small_step_in_the_middle() {
        let (voices, cues) = film(1800.0);
        // The second half was taken from another release.
        let subtitle = late(&cues, |time| if time < 900.0 { 0.0 } else { 0.3 });
        let timing = Match::new(&subtitle, 120.0)
            .fit(&hear(&voices, 0.0, 1800.0))
            .unwrap();
        assert_eq!(timing.segments.len(), 2, "{:?}", timing.segments);
        assert!((timing.segments[1].from - 900.0).abs() < 60.0);
        assert!(wrong(&timing, &cues, &subtitle) < 0.03);
    }

    #[test]
    fn shows_every_line_once_at_a_small_step() {
        let (voices, cues) = film(1200.0);
        let sound = hear(&voices, 0.0, 1200.0);
        for by in [0.2, 0.3, 0.45, -0.2, -0.3, -0.45] {
            for middle in [590.0, 600.0, 607.0, 615.0] {
                let subtitle = late(&cues, |time| if time < middle { 0.0 } else { by });
                let timing = Match::new(&subtitle, 120.0).fit(&sound).unwrap();
                assert!(wrong(&timing, &cues, &subtitle) < 0.05, "{} {}", by, middle);
            }
        }
    }

    #[test]
    fn follows_a_subtitle_that_is_a_little_slower() {
        let (voices, cues) = film(3600.0);
        // Two seconds in an hour: too little for a speed of its own.
        let subtitle = late(&cues, |time| time * 0.0005);
        let timing = Match::new(&subtitle, 120.0)
            .fit(&hear(&voices, 0.0, 3600.0))
            .unwrap();
        let wrong = wrong(&timing, &cues, &subtitle);
        assert!(wrong < 0.1, "{wrong} {:?}", timing.segments);
    }

    #[test]
    fn leaves_a_steady_film_alone() {
        let (voices, cues) = film(3600.0);
        // People place their lines a little early or late, and that is no step.
        let subtitle: Vec<Cue> = cues
            .iter()
            .enumerate()
            .map(|(index, cue)| {
                let by = (index * 7 % 11) as f64 * 0.02 - 0.1;
                Cue::new(cue.start + 5.0 + by, cue.end + 5.0 + by)
            })
            .collect();
        let mut matching = Match::new(&subtitle, 120.0);
        for until in [120.0, 600.0, 3600.0] {
            let timing = matching.fit(&hear(&voices, 0.0, until)).unwrap();
            assert_eq!(timing.segments.len(), 1, "{:?}", timing.segments);
        }
    }

    #[test]
    fn a_long_part_that_others_do_not_have_takes_no_line_away() {
        let (voices, cues) = film(900.0);
        // Somebody talks for five minutes before the film, and the subtitle knows nothing about that.
        let subtitle: Vec<Cue> = cues
            .iter()
            .filter(|cue| cue.start > 300.0)
            .cloned()
            .collect();
        let matching = Match::new(&subtitle, 400.0);
        let borders: Vec<Borders> = matching
            .lines
            .iter()
            .map(|line| line.borders(1.0))
            .collect();
        let sound = hear(&voices, 0.0, 420.0);
        // By chance the lines from later in the film fit that talk.
        let from = matching.change(&sound, (1.0, &borders), (-300.0, 0.0), (10, 0.0));
        let first = subtitle[0].start;
        assert!(from < first && from > 270.0, "{} {}", from, first);
    }

    #[test]
    fn a_change_is_not_between_two_lines_that_start_together() {
        let mut voices = Voices {
            start: 0.0,
            scores: vec![0.05; (400.0 / HOP) as usize],
        };
        let mut talk = |from: f64, to: f64| {
            let moments = (from / HOP) as usize..(to / HOP) as usize;
            voices.scores[moments].fill(0.95);
        };
        talk(305.0, 308.0);
        talk(315.0, 316.0);
        // The first and the last line belong to the same talk, before and after the change.
        let lines = [(305.0, 308.0), (315.0, 316.0), (405.0, 408.0)];
        let cues: Vec<Cue> = lines.map(|(start, end)| Cue::new(start, end)).to_vec();
        let matching = Match::new(&cues, 120.0);
        let borders = matching.lines.iter().map(|line| line.borders(1.0));
        let borders: Vec<Borders> = borders.collect();
        let sound = hear(&voices, 0.0, 390.0);
        let after =
            |earliest: f64| matching.change(&sound, (1.0, &borders), (0.0, -100.0), (10, earliest));
        assert!((after(0.0) - 315.05).abs() < 1e-6, "{}", after(0.0));
        // Another change was later than that already.
        assert!(after(320.0) > 320.0, "{}", after(320.0));
    }

    #[test]
    fn a_far_change_is_less_likely_than_a_near_one() {
        let steps = (400.0 / STEP) as usize;
        let mut chances = vec![0.0; 2 * steps + 1];
        chances[steps] = 1.0;
        let later = changed(&chances, 400.0);
        let at = |seconds: f64| later[steps + (seconds / STEP) as usize];
        assert!((later.iter().sum::<f32>() - 1.0).abs() < 0.01);
        assert!(at(3.0) > 5.0 * at(30.0), "{} {}", at(3.0), at(30.0));
        assert!(at(30.0) > 5.0 * at(350.0), "{} {}", at(30.0), at(350.0));
        assert!(at(350.0) > 0.0);
    }

    #[test]
    fn many_pieces_at_once_are_almost_the_same_as_one_after_the_other() {
        let steps = (400.0 / STEP) as usize;
        let mut chances = vec![0.0; 2 * steps + 1];
        chances[steps] = 1.0;
        let at_once = onward(chances.clone(), 400.0, STRIDE);
        let slowly = (0..STRIDE).fold(chances, |chances, _| onward(chances, 400.0, 1));
        for seconds in [0.0, 0.1, 3.0, 30.0, 300.0] {
            let step = steps + (seconds / STEP) as usize;
            let share = at_once[step] / slowly[step];
            assert!((0.8..1.25).contains(&share), "{}: {}", seconds, share);
        }
        assert!((at_once.iter().sum::<f32>() - 1.0).abs() < 0.02);
    }

    #[test]
    fn hears_two_parts_that_are_far_from_each_other() {
        let (voices, cues) = film(6000.0);
        let subtitle = change(&cues, |time| time - 14.2);
        let mut sound = hear(&voices, 0.0, 90.0);
        sound.add(&Voices {
            start: 5400.0,
            scores: voices.scores[(5400.0 / HOP) as usize..(5490.0 / HOP) as usize].to_vec(),
        });
        let timing = Match::new(&subtitle, 400.0).fit(&sound).unwrap();
        assert_eq!(timing.segments.len(), 1, "{:?}", timing.segments);
        assert_eq!(timing.chances.len(), sound.0.len());
        assert!(timing.is_sure(60.0) && timing.is_sure(5430.0));
        assert!(error(&timing, 5400.0, 5414.2) < 0.2);
    }

    #[test]
    fn a_start_that_is_not_clear_follows_the_first_clear_part() {
        let (mut voices, cues) = film(600.0);
        // The music at the start sounds like talk now and then.
        for (index, score) in voices.scores[..(90.0 / HOP) as usize]
            .iter_mut()
            .enumerate()
        {
            *score = if index / 40 % 5 == 0 { 0.8 } else { 0.3 };
        }
        let subtitle = change(&cues, |time| time - 40.0);
        let timing = Match::new(&subtitle, 120.0)
            .fit(&hear(&voices, 0.0, 300.0))
            .unwrap();
        assert_eq!(timing.segments.len(), 1, "{:?}", timing.segments);
        assert!(error(&timing, 10.0, 50.0) < 0.2, "{:?}", timing.segments);
    }

    #[test]
    fn lines_do_not_go_where_somebody_talks_before_the_film() {
        let (voices, cues) = film(900.0);
        // The subtitle has nothing but a title for the first four minutes, although somebody talks there.
        let mut subtitle = change(&cues, |time| time - 46.0);
        subtitle.retain(|cue| cue.start > 194.0);
        subtitle.insert(0, Cue::new(60.0, 63.0));
        let first = subtitle[1].start;
        let mut matching = Match::new(&subtitle, 400.0);
        let timing = matching.fit(&hear(&voices, 0.0, 420.0)).unwrap();
        assert!(timing.is_clear(330.0), "{}", timing.chance(330.0));
        assert_eq!(timing.segments.len(), 1, "{:?}", timing.segments);
        assert!(error(&timing, first, first + 46.0) < 0.2);
    }

    #[test]
    fn does_not_trust_silence_or_another_film() {
        let (voices, cues) = film(600.0);
        let silence = Voices {
            start: 0.0,
            scores: vec![0.02; 5000],
        };
        let timing = Match::new(&cues, 120.0)
            .fit(&hear(&silence, 0.0, 60.0))
            .unwrap();
        assert!(timing.chance(30.0) < 0.8, "{}", timing.chance(30.0));
        let mut backwards = change(&cues, |time| 600.0 - time);
        backwards
            .iter_mut()
            .for_each(|cue| std::mem::swap(&mut cue.start, &mut cue.end));
        backwards.reverse();
        for until in [120.0, 300.0, 590.0] {
            let timing = Match::new(&backwards, 120.0)
                .fit(&hear(&voices, 0.0, until))
                .unwrap();
            for time in [30.0, until / 2.0, until] {
                assert!(!timing.is_clear(time), "{until}: {}", timing.chance(time));
            }
        }
        assert!(Match::new(&cues, 120.0).fit(&Sound::default()).is_none());
        assert!(Match::new(&[], 120.0)
            .fit(&hear(&voices, 0.0, 60.0))
            .is_none());
    }

    #[test]
    fn a_part_that_is_not_clear_follows_the_rest_of_the_film() {
        let timing = |chances: &[f64]| Timing {
            segments: Vec::new(),
            chances: chances
                .iter()
                .enumerate()
                .map(|(index, chance)| (index as f64 * PIECE, *chance))
                .collect(),
            fits: 0.0,
            seen: 0.0,
            belongs: Belongs::SURE,
        };
        assert!(timing(&[0.9, 0.3, 0.9]).is_clear(PIECE * 1.5));
        assert!(!timing(&[0.9, 0.3]).is_clear(PIECE * 1.5));
        assert!(timing(&[0.9, 0.3]).is_clear(PIECE * 0.5));
        assert!(!timing(&[]).is_clear(0.0));
    }

    #[test]
    fn an_offset_that_is_far_away_has_to_be_surer() {
        let timing = |offset: f64, chance: f64| Timing {
            segments: vec![Segment {
                from: 0.0,
                rate: 1.0,
                offset,
            }],
            chances: vec![(0.0, chance), (PIECE, chance)],
            fits: 0.0,
            seen: 0.0,
            belongs: Belongs::SURE,
        };
        assert!(timing(20.0, 0.85).is_clear(PIECE));
        assert!(!timing(-359.4, 0.85).is_clear(PIECE));
        assert!(timing(-359.4, 0.95).is_clear(PIECE));
    }

    #[test]
    fn knows_what_was_heard() {
        let part = |start: f64, seconds: f64| Voices {
            start,
            scores: vec![0.5; (seconds / HOP) as usize],
        };
        let mut sound = Sound::default();
        assert_eq!(sound.missing(0.0, 60.0), Some(0.0));
        sound.add(&part(0.0, 40.0));
        assert!((sound.missing(0.0, 60.0).unwrap() - 40.0).abs() < 0.05);
        // A hole of half a second is not worth hearing again.
        sound.add(&part(40.5, 30.0));
        assert!((sound.missing(0.0, 90.0).unwrap() - 70.5).abs() < 0.05);
        assert_eq!(sound.missing(0.0, 70.0), None);
        assert!((sound.seconds() - 70.0).abs() < 0.1);
        assert_eq!(sound.parts().len(), 2);
        assert!((sound.parts()[1].start - 40.5).abs() < HOP);
    }
}
