//! The lines of the subtitles inside a file, as they pass.
//!
//! Some programs that copy a disc write no index for its subtitles. Their lines still lie between the pictures and the
//! sound, so whoever reads a part of the film sees when each of them comes and goes. Most subtitles that people share
//! were made from the ones of a disc: of twenty lines, nineteen start within a twentieth of a second of one in there.
//! So two lines say more about the timing than half a minute of talk.

use super::audio::HOP;
use std::{
    collections::BTreeMap,
    ops::Range,
    sync::{Arc, Mutex, PoisonError},
};

/// When a subtitle shows a line, and when it takes one away, in seconds.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Changes {
    pub shows: Vec<f64>,
    pub clears: Vec<f64>,
}

/// The lines in one part of the video.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Passed {
    /// Every line between these two times was seen, in seconds.
    pub from: f64,
    pub until: f64,
    /// By the number of the track. One without a line in this part is here too.
    pub tracks: BTreeMap<u64, Changes>,
}

/// A subtitle inside the file whose lines are not in its index.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Captions {
    pub number: u64,
    /// It is made of pictures, and a tiny one of them takes the line away.
    pub is_drawn: bool,
}

/// Where everybody who reads the file leaves the lines that passed, until somebody takes them.
#[derive(Debug, Clone, Default)]
pub struct Basket(Arc<Mutex<Vec<Passed>>>);

/// Nobody has to take them, so there are never more parts than this.
const MOST_PARTS: usize = 1 << 12;

impl Basket {
    fn put(&self, passed: Passed) {
        let mut parts = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if parts.len() < MOST_PARTS {
            parts.push(passed);
        }
    }

    pub fn take(&self) -> Vec<Passed> {
        std::mem::take(&mut *self.0.lock().unwrap_or_else(PoisonError::into_inner))
    }
}

/// A picture with fewer bytes than this shows nothing.
const NOTHING_DRAWN: u64 = 200;
/// So much is passed on at once, in seconds.
const AT_ONCE: f64 = 1.0;
/// A line can be written this much after the sound of its time, in seconds.
const LATE: f64 = 0.5;
/// The sound of a film goes on in small steps. A larger one is a broken file or another part of it, in seconds.
const LONGEST_STEP: f64 = 5.0;

/// Notices the lines while somebody reads a part of the file for its sound.
pub struct Watcher {
    captions: Vec<Captions>,
    basket: Basket,
    /// What was not passed on yet starts here.
    from: Option<f64>,
    tracks: BTreeMap<u64, Changes>,
    /// The line that came last, whose length can follow.
    last: Option<(u64, f64)>,
}

impl Watcher {
    pub fn new(captions: &[Captions], basket: &Basket) -> Self {
        Self {
            captions: captions.to_vec(),
            basket: basket.clone(),
            from: None,
            tracks: BTreeMap::new(),
            last: None,
        }
    }

    /// Something of a track comes at a time, in seconds, with so many bytes.
    pub fn line(&mut self, track: u64, time: f64, size: u64) {
        self.last = None;
        let Some(captions) = self.captions.iter().find(|one| one.number == track) else {
            return;
        };
        let changes = self.tracks.entry(track).or_default();
        if captions.is_drawn && size < NOTHING_DRAWN {
            changes.clears.push(time);
        } else {
            changes.shows.push(time);
            self.last = Some((track, time));
        }
    }

    /// How long the last line stays, in seconds.
    pub fn lasts(&mut self, length: f64) {
        if let Some((track, time)) = self.last.take().filter(|_| length > 0.0) {
            self.tracks
                .entry(track)
                .or_default()
                .clears
                .push(time + length);
        }
    }

    /// The sound of the film is read up to a time, in seconds.
    pub fn reached(&mut self, time: f64) {
        self.last = None;
        let from = *self.from.get_or_insert(time);
        let until = time - LATE;
        if until > from + LONGEST_STEP || time < from - LONGEST_STEP {
            // Nobody saw what lies between. A line of the new part can come right before its sound.
            self.from = Some(time);
            let is_here = |one: &f64| (time..time + LONGEST_STEP).contains(one);
            for changes in self.tracks.values_mut() {
                changes.shows.retain(is_here);
                changes.clears.retain(is_here);
            }
            return;
        }
        if self.captions.is_empty() || until < from + AT_ONCE {
            return;
        }
        let mut tracks = BTreeMap::new();
        for captions in &self.captions {
            let kept = self.tracks.entry(captions.number).or_default();
            let before = |times: &mut Vec<f64>| -> Vec<f64> {
                let (now, later) = times.drain(..).partition(|time| *time < until);
                *times = later;
                now
            };
            let (shows, clears) = (before(&mut kept.shows), before(&mut kept.clears));
            tracks.insert(captions.number, Changes { shows, clears });
        }
        self.from = Some(until);
        self.basket.put(Passed {
            from,
            until,
            tracks,
        });
    }
}

/// Everything that passed of a video.
#[derive(Default)]
pub struct Lines {
    parts: Vec<Range<f64>>,
    tracks: BTreeMap<u64, Changes>,
}

/// What a start and an end of a line say at every moment of a piece, as a natural logarithm, when the subtitle was made
/// from this track. Zero where nothing was seen.
pub struct Says {
    pub shows: Vec<f32>,
    pub clears: Vec<f32>,
}

/// How much more likely a line starts so far from one inside the file than anywhere else, in seconds and as a natural
/// logarithm, and the same for its end. Measured with the subtitles that people made for a film with 35 inside. The
/// timing is looked for in steps of a tenth of a second, so less than half of that has to be as good as nothing.
type Closeness = [(f64, f32); 5];
const SHOWS: Closeness = [
    (0.0, 3.2),
    (0.05, 2.8),
    (0.1, 1.2),
    (0.15, 0.0),
    (0.25, -0.9),
];
const CLEARS: Closeness = [
    (0.0, 2.6),
    (0.05, 2.2),
    (0.1, 0.8),
    (0.15, 0.0),
    (0.25, -0.6),
];
/// Two lines of a track do not start as close to each other as this, so it is the same one, seen again.
const SAME: f64 = 0.002;

/// Between two distances it is something of both.
fn says(closeness: &Closeness, distance: f64) -> f32 {
    let next = closeness.partition_point(|step| step.0 < distance);
    match (
        next.checked_sub(1).map(|at| closeness[at]),
        closeness.get(next),
    ) {
        (None, Some(first)) => first.1,
        (Some(last), None) => last.1,
        (Some(before), Some(after)) => {
            let share = ((distance - before.0) / (after.0 - before.0)) as f32;
            before.1 * (1.0 - share) + after.1 * share
        }
        (None, None) => 0.0,
    }
}

/// How far a time is from the closest one.
fn distance(times: &[f64], time: f64) -> f64 {
    let next = times.partition_point(|one| *one < time);
    let near = times[next.saturating_sub(1)..].iter().take(2);
    near.map(|one| (one - time).abs())
        .fold(f64::INFINITY, f64::min)
}

/// Adds times to others, all in order, and none twice.
fn merge(times: &mut Vec<f64>, more: &[f64]) {
    times.extend(more.iter().filter(|time| time.is_finite()));
    times.sort_by(f64::total_cmp);
    times.dedup_by(|later, before| *later - *before < SAME);
}

impl Lines {
    pub fn add(&mut self, passed: &Passed) {
        for (number, changes) in &passed.tracks {
            let track = self.tracks.entry(*number).or_default();
            merge(&mut track.shows, &changes.shows);
            // A line that follows at once takes the one before it away.
            merge(&mut track.clears, &changes.clears);
            merge(&mut track.clears, &changes.shows);
        }
        self.parts.push(passed.from..passed.until);
    }

    /// What every track says in a piece that starts at a time and has so many moments. Nothing when none of it was seen.
    pub fn says(&self, start: f64, moments: usize) -> Vec<Says> {
        let time = |moment: usize| start + moment as f64 * HOP;
        let end = time(moments);
        let parts = self.parts.iter();
        let parts: Vec<_> = parts
            .filter(|part| part.start < end && part.end > start)
            .collect();
        if parts.is_empty() {
            return Vec::new();
        }
        let is_seen = |time: f64| parts.iter().any(|part| part.contains(&time));
        let seen: Vec<bool> = (0..moments).map(|moment| is_seen(time(moment))).collect();
        let every = |times: &[f64], closeness: &Closeness| -> Vec<f32> {
            let moments = seen.iter().enumerate();
            let says = moments.map(|(moment, is_seen)| match is_seen {
                true => says(closeness, distance(times, time(moment))),
                false => 0.0,
            });
            says.collect()
        };
        let tracks = self.tracks.values();
        let tracks = tracks.map(|track| Says {
            shows: every(&track.shows, &SHOWS),
            clears: every(&track.clears, &CLEARS),
        });
        tracks.collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn passed(from: f64, until: f64, shows: &[f64], clears: &[f64]) -> Passed {
        let (shows, clears) = (shows.to_vec(), clears.to_vec());
        let tracks = BTreeMap::from([(7, Changes { shows, clears })]);
        Passed {
            from,
            until,
            tracks,
        }
    }

    #[test]
    fn a_line_says_the_most_where_it_starts_and_ends() {
        let mut lines = Lines::default();
        lines.add(&passed(2.0, 8.0, &[4.0], &[6.0]));
        // The same line again, when a part was read twice.
        lines.add(&passed(3.0, 8.0, &[4.0005], &[6.0]));
        assert_eq!(lines.tracks[&7].shows, [4.0]);
        assert_eq!(lines.tracks[&7].clears, [4.0, 6.0]);
        let says = &lines.says(0.0, (10.0 / HOP) as usize)[0];
        let at = |says: &[f32], time: f64| says[(time / HOP).round() as usize];
        assert!(at(&says.shows, 4.0) > 3.0 && at(&says.shows, 4.06) > 2.0);
        assert!(at(&says.shows, 3.0) < -0.8 && at(&says.shows, 6.0) < -0.8);
        assert!(at(&says.clears, 6.0) > 2.5 && at(&says.clears, 5.0) < -0.5);
        // Nobody looked there.
        assert_eq!((at(&says.shows, 1.0), at(&says.shows, 9.0)), (0.0, 0.0));
        assert!(lines.says(20.0, 100).is_empty());
    }

    #[test]
    fn notices_the_lines_while_the_sound_is_read() {
        let drawn = Captions {
            number: 3,
            is_drawn: true,
        };
        let written = Captions {
            number: 4,
            is_drawn: false,
        };
        let basket = Basket::default();
        let mut watcher = Watcher::new(&[drawn, written], &basket);
        watcher.reached(10.0);
        watcher.line(3, 10.4, 9000);
        // The pictures of another film kind have no length, and this one has.
        watcher.line(4, 10.5, 30);
        watcher.lasts(2.0);
        watcher.line(9, 10.6, 9000);
        watcher.reached(11.2);
        assert!(basket.take().is_empty());
        watcher.line(3, 11.9, 40);
        watcher.reached(12.2);
        let passed = basket.take();
        assert_eq!(passed.len(), 1);
        assert_eq!((passed[0].from, passed[0].until), (10.0, 11.7));
        assert_eq!(passed[0].tracks[&3].shows, [10.4]);
        assert_eq!(passed[0].tracks[&4].shows, [10.5]);
        assert_eq!(passed[0].tracks.len(), 2);
        // The ends came after what was passed on.
        watcher.reached(14.0);
        let passed = basket.take();
        assert_eq!((passed[0].from, passed[0].until), (11.7, 13.5));
        assert_eq!(passed[0].tracks[&3].clears, [11.9]);
        assert_eq!(passed[0].tracks[&4].clears, [12.5]);
    }

    #[test]
    fn nobody_saw_what_a_broken_file_leaves_out() {
        let captions = Captions {
            number: 3,
            is_drawn: true,
        };
        let basket = Basket::default();
        let mut watcher = Watcher::new(&[captions], &basket);
        watcher.reached(10.0);
        watcher.line(3, 10.4, 9000);
        watcher.line(3, 86_399.5, 9000);
        watcher.reached(86_399.0);
        assert!(basket.take().is_empty());
        watcher.reached(86_401.0);
        let passed = basket.take();
        assert_eq!((passed[0].from, passed[0].until), (86_399.0, 86_400.5));
        assert_eq!(passed[0].tracks[&3].shows, [86_399.5]);
        // The broken time was only the first one.
        watcher.reached(20.0);
        watcher.reached(22.0);
        let passed = basket.take();
        assert_eq!((passed[0].from, passed[0].until), (20.0, 21.5));
    }

    #[test]
    fn a_part_without_a_line_says_that_there_is_none() {
        let mut lines = Lines::default();
        lines.add(&passed(0.0, 5.0, &[], &[]));
        let says = &lines.says(0.0, 100)[0];
        assert!(says.shows.iter().all(|says| *says == -0.9));
    }
}
