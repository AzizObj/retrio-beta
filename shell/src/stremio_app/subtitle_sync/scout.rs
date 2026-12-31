//! Hears a few parts of a video ahead of the viewer, beside the player.
//!
//! A film can start with minutes of music, and the player gives its sound only in the order in which it downloads. The
//! subtitle tells where people talk with pauses that come nowhere else like that, and half a minute there says more
//! about the timing than the first minutes do.

use super::{
    audio::{NoSound, TooLong, Way},
    ear::{after_warm_up, WARM_UP},
    talk::{self, Sound, Voices, PIECE},
    Cue,
};
use flume::Receiver;
use std::{
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    thread,
    time::{Duration, Instant},
};

/// How far ahead a part can be, in seconds. Versions of a film are cut in other places, so what is right much later is
/// wrong here more often.
const AHEAD: f64 = 480.0;
/// No film is longer, whatever a broken file says.
const LONGEST: f64 = 24.0 * 3600.0;
/// Less than this is not worth its download, in seconds.
const SHORTEST: f64 = 12.0;
/// The player has to hold so much before anything is downloaded beside it, in seconds, and the download stops when it
/// holds less than that.
const ENOUGH_HELD: f64 = 8.0;
const LEAST_HELD: f64 = 4.0;
/// Who only follows a film hears so much of it, between so many seconds ahead of the viewer.
const FOLLOW_PART: f64 = 15.0;
const FOLLOW_AHEAD: std::ops::Range<f64> = 20.0..150.0;
/// The player gets this far by itself while a part is on its way, in seconds.
const SOON: f64 = 10.0;
/// So much of what the player holds is heard in that time, in seconds.
const HEARD_SOON: f64 = 60.0;
/// So many parts are heard at most for one subtitle.
const MOST_PARTS: usize = 6;
/// So much may be downloaded for one search, in bytes. In the heaviest files it is a minute of the film. A check brings
/// less, because nobody waits for it.
const MOST_BYTES: f64 = 600e6;
const MOST_FOR_CHECK: f64 = 300e6;
/// All searches in one video bring no more than this part of it, when that is more than one search may bring.
const MOST_OF_FILM: f64 = 0.05;
/// Who follows a film to its end brings a sixteenth of it, and has that for itself.
const MOST_TO_FOLLOW: f64 = 0.07;
/// The engine reads the film for one of us at a time, and the others wait. That is nothing for a part with one request, but
/// a larger one, in bytes, would lose its place after every request, and most of its time.
const LARGE_PART: f64 = 16e6;
/// A server that refuses is asked again after so long, and the last one counts from then on. One connection may be all that
/// it allows, but some only have a bad moment.
const REFUSED: [Duration; 3] = [
    Duration::from_secs(20),
    Duration::from_secs(60),
    Duration::from_secs(300),
];
/// The film stood still while something was downloaded beside it, so it has the line for itself for so long.
const FILM_ALONE: Duration = Duration::from_secs(20);
/// Who asks for a timing again gets another try, but not so soon after the last one.
const FORGIVE_AFTER: Duration = Duration::from_secs(10);
/// What is there after this time is all that a part gives.
const TIMEOUT: Duration = Duration::from_secs(20);

/// What the parts are heard for.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Goal {
    /// The viewer waits for the timing of a subtitle.
    Timing,
    /// The inside of the file gave the timing. It can be a little early or late, but then it is so in the whole film.
    Check,
    /// The timing is clear, and what the player holds cannot be heard. The timing can change later in the film, so a short
    /// part ahead tells now and then whether it did.
    Follow,
}

impl Goal {
    /// So many are on their way at the same time, when their places in the file are known.
    fn most_at_once(self) -> usize {
        match self {
            Self::Timing => 3,
            Self::Check => 2,
            Self::Follow => 1,
        }
    }

    /// How long a part is, in seconds.
    fn part(self) -> f64 {
        match self {
            Self::Timing | Self::Check => PIECE,
            Self::Follow => FOLLOW_PART,
        }
    }

    /// So many parts are heard at most after one plan.
    fn most_parts(self) -> usize {
        match self {
            Self::Timing | Self::Check => MOST_PARTS,
            Self::Follow => 1,
        }
    }
}

/// How a film from the network plays at the moment.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Playing {
    /// How much the player holds from the viewer on, in seconds.
    pub held: f64,
    /// The film stands still until more of it is there.
    pub waits: bool,
    pub bytes_per_second: f64,
    /// How big the file is, in bytes.
    pub size: f64,
    /// What the player holds can be heard. If not, a part close to the viewer is worth its download too.
    pub is_heard: bool,
}

/// A part on its way. It comes again and again, longer every time.
struct Underway {
    goal: Goal,
    /// Where it starts, and how long it is, in seconds.
    place: f64,
    length: f64,
    /// How much of it came, and how many bytes all of it has.
    heard: f64,
    bytes: f64,
    part: Receiver<anyhow::Result<Voices>>,
}

pub struct Scout {
    goal: Goal,
    /// Where to hear next. The best place is the last one.
    places: Vec<f64>,
    /// How much was asked for in this search and since the video started, in bytes, and how much to follow the film.
    bytes: f64,
    all_bytes: f64,
    followed: f64,
    now: Vec<Underway>,
    /// How often the server did not give more than it gives to the player, and when it did that last.
    refused: usize,
    refused_at: Option<Instant>,
    /// When the film stood still beside it.
    slow_at: Option<Instant>,
    /// Nothing came of a part in all of its time, so the next ones come one after the other.
    is_narrow: bool,
    /// Where that was since the last plan. The second time there is the last one, or the search would hear nothing else.
    late: Vec<f64>,
    stop: Arc<AtomicBool>,
}

impl Scout {
    pub fn new() -> Self {
        Self {
            goal: Goal::Timing,
            places: Vec::new(),
            bytes: 0.0,
            all_bytes: 0.0,
            followed: 0.0,
            now: Vec::new(),
            refused: 0,
            refused_at: None,
            slow_at: None,
            is_narrow: false,
            late: Vec::new(),
            stop: Arc::default(),
        }
    }

    /// Finds the places that tell the most about a subtitle. What is on its way already still comes.
    pub fn plan(&mut self, goal: Goal, cues: &[Cue], viewer: f64, duration: f64) {
        let (from, to) = match goal {
            Goal::Timing => (viewer, (viewer + AHEAD).min(duration)),
            Goal::Check => (0.0, duration),
            Goal::Follow => (
                viewer + FOLLOW_AHEAD.start,
                (viewer + FOLLOW_AHEAD.end).min(duration),
            ),
        };
        // Nobody talks after the last line.
        let last = cues.iter().map(|cue| cue.end).fold(0.0, f64::max);
        let to = to.min(last + PIECE).min(LONGEST);
        self.goal = goal;
        self.bytes = 0.0;
        self.late.clear();
        self.places = talk::telling(cues, from, to);
        self.places.truncate(goal.most_parts());
        self.places.reverse();
    }

    /// Nothing is left to hear, and nothing is on its way.
    pub fn is_idle(&self) -> bool {
        self.places.is_empty() && self.now.is_empty()
    }

    /// Stops everything, until there is another plan.
    pub fn rest(&mut self) {
        self.places.clear();
        self.halt();
    }

    /// The film needs the line for itself now. The places are still worth a visit later.
    fn wait(&mut self) {
        self.slow_at = Some(Instant::now());
        self.places.extend(self.now.iter().map(|now| now.place));
        self.halt();
    }

    /// Stops what is on its way. What did not come yet costs nothing.
    fn halt(&mut self) {
        std::mem::take(&mut self.stop).store(true, Ordering::Relaxed);
        for part in std::mem::take(&mut self.now) {
            // More of it came than what was heard.
            self.give_back(&part, part.heard + SOON);
        }
    }

    /// Of a part only so many seconds came, so the rest can be used for another one.
    fn give_back(&mut self, part: &Underway, came: f64) {
        let rest = part.bytes * (1.0 - (came / part.length).min(1.0));
        self.bytes = (self.bytes - rest).max(0.0);
        let all = self.all_of(part.goal);
        *all = (*all - rest).max(0.0);
    }

    /// How much was asked for since the video started, for who searches or for who follows.
    fn all_of(&mut self, goal: Goal) -> &mut f64 {
        match goal {
            Goal::Follow => &mut self.followed,
            Goal::Timing | Goal::Check => &mut self.all_bytes,
        }
    }

    /// The viewer asks once more, so the server is asked once more too.
    pub fn forgive(&mut self) {
        if self
            .refused_at
            .is_some_and(|at| at.elapsed() >= FORGIVE_AFTER)
        {
            self.refused = 0;
            self.refused_at = None;
        }
    }

    /// Whether the server is left alone now.
    fn is_refused(&self) -> bool {
        self.refused_at.is_some_and(|at| {
            let last = REFUSED[REFUSED.len() - 1];
            at.elapsed() < *REFUSED.get(self.refused.max(1) - 1).unwrap_or(&last)
        })
    }

    /// Goes on, and gives what was heard in the meantime. `center` is for sound with a speaker in the middle, and
    /// `playing` is nothing for a file on this computer.
    pub fn step(
        &mut self,
        (tools, way, center): (&Path, &Way, bool),
        sound: &Sound,
        viewer: f64,
        playing: Option<Playing>,
    ) -> Vec<Voices> {
        let mut heard = Vec::new();
        let mut refused = Vec::new();
        let mut late = Vec::new();
        for mut now in std::mem::take(&mut self.now) {
            match now.part.try_iter().last() {
                Some(Ok(voices)) => {
                    now.heard = voices.length();
                    heard.push(voices);
                }
                Some(Err(error)) => {
                    eprintln!("Cannot hear the video ahead: {error:#}");
                    // Where this part has no sound, the next one can have some.
                    if error.downcast_ref::<NoSound>().is_none() {
                        self.give_back(&now, now.heard);
                        // A line with too much on it is no server that says no.
                        let is_late = error.downcast_ref::<TooLong>().is_some();
                        if is_late { &mut late } else { &mut refused }.push(now.place);
                    }
                    continue;
                }
                None => {}
            }
            // Another plan can have the same place, and `sound` does not know yet that it was heard.
            self.places.retain(|place| !is_near(*place, now.place));
            if !now.part.is_disconnected() || !now.part.is_empty() {
                self.now.push(now);
            }
        }
        if !late.is_empty() {
            self.is_narrow = true;
            let is_late = |place: &f64| late.iter().any(|late| is_near(*late, *place));
            self.places.retain(|place| !is_late(place));
            late.retain(|place| !self.late.iter().any(|before| is_near(*before, *place)));
            self.late.extend(&late);
            // Another place can be nearer to what is there already.
            self.places.splice(0..0, late);
        }
        if !refused.is_empty() {
            // Several that were refused together are one bad moment.
            if !self.is_refused() {
                self.refused += 1;
                self.refused_at = Some(Instant::now());
            }
            self.places.extend(refused);
        }
        // The film comes first.
        let is_slow = playing.is_some_and(|film| film.waits || film.held < LEAST_HELD);
        if is_slow && !self.now.is_empty() {
            self.wait();
        }
        if self.slow_at.is_some_and(|at| at.elapsed() < FILM_ALONE) {
            return heard;
        }
        // A server that refused one may allow no more than one.
        let is_alone = self.refused > 0 || self.is_narrow;
        let most = at_once(self.goal, way, playing).min(if is_alone { 1 } else { usize::MAX });
        while !self.is_refused() && self.now.len() < most {
            let Some((place, length, bytes)) = self.next(way, sound, viewer, playing) else {
                break;
            };
            let (sender, part_of_it) = flume::unbounded();
            let (tools, way, stop) = (tools.to_owned(), way.clone(), self.stop.clone());
            thread::spawn(move || {
                let start = (place - WARM_UP).max(0.0);
                // A little more, so nothing is missing at the end.
                let part = (start, place + length + 0.1 - start);
                let take = |voices| sender.send(Ok(after_warm_up(voices, 0.0))).is_ok();
                if let Err(error) = way.follow((&tools, center), part, TIMEOUT, &stop, take) {
                    sender.send(Err(error)).ok();
                }
            });
            self.now.push(Underway {
                goal: self.goal,
                place,
                length,
                heard: 0.0,
                bytes,
                part: part_of_it,
            });
        }
        heard
    }

    /// The next part that nobody heard yet and that the player does not have soon: where it starts, how long it is, and
    /// how many bytes it has.
    fn next(
        &mut self,
        way: &Way,
        sound: &Sound,
        viewer: f64,
        playing: Option<Playing>,
    ) -> Option<(f64, f64, f64)> {
        let is_heard = playing.filter(|film| film.is_heard);
        let soon = is_heard.map_or(0.0, |film| {
            let until = viewer + film.held;
            let first = sound.missing(viewer, until).unwrap_or(until);
            (until + SOON).min(first + HEARD_SOON)
        });
        while let Some(place) = self.places.pop() {
            let is_coming = self.now.iter().any(|now| is_near(now.place, place));
            let part = self.goal.part();
            let is_heard = || sound.missing(place, place + part).is_none();
            // A check also hears what is behind the viewer, and the player does not have that any more.
            let is_past = place < viewer && self.goal == Goal::Check;
            if is_coming || place + part <= soon && !is_past || is_heard() {
                continue;
            }
            let bytes = match (way, playing) {
                (_, None) => 0.0,
                (Way::Direct(direct), _) => direct.bytes(place, part) as f64,
                (_, Some(film)) => film.bytes_per_second * part,
            };
            let most = match self.goal {
                Goal::Timing => MOST_BYTES,
                Goal::Check | Goal::Follow => MOST_FOR_CHECK,
            };
            let share = match self.goal {
                Goal::Follow => MOST_TO_FOLLOW,
                Goal::Timing | Goal::Check => MOST_OF_FILM,
            };
            let of_film = playing.map_or(0.0, |film| film.size * share);
            // Who only follows a small film needs no more than its share.
            let in_all = if self.goal == Goal::Follow && of_film > 0.0 {
                of_film
            } else {
                of_film.max(most)
            };
            let left = (in_all - *self.all_of(self.goal)).min(most - self.bytes);
            let length = if bytes > left {
                part * left / bytes
            } else {
                part
            };
            if length < SHORTEST {
                break;
            }
            let bytes = bytes.min(left);
            self.bytes += bytes;
            *self.all_of(self.goal) += bytes;
            return Some((place, length, bytes));
        }
        self.places.clear();
        None
    }
}

/// Whether two parts are the same one.
fn is_near(one: f64, other: f64) -> bool {
    (one - other).abs() < PIECE / 2.0
}

/// How many parts can be on their way together. The more of the film the player holds, the less it is in danger.
fn at_once(goal: Goal, way: &Way, playing: Option<Playing>) -> usize {
    let most = match way {
        Way::Direct(_) => goal.most_at_once(),
        Way::Opened(_) => 1,
    };
    match playing {
        Some(film) if film.waits => 0,
        Some(film) => {
            let is_large = film.bytes_per_second * goal.part() > LARGE_PART;
            let most = if is_large { 1 } else { most };
            most.min((film.held / ENOUGH_HELD) as usize)
        }
        None => most,
    }
}

impl Drop for Scout {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::{
        super::{
            audio::Audio,
            direct::{Clusters, Direct, Map},
            source::Bytes,
            talk::tests::{film, hear},
        },
        *,
    };

    const PLAYS: Playing = Playing {
        held: 60.0,
        waits: false,
        bytes_per_second: 1e6,
        size: 1e9,
        is_heard: true,
    };
    const WAITS: Playing = Playing {
        waits: true,
        ..PLAYS
    };

    /// Nobody talks in the first two minutes.
    fn cues() -> Vec<Cue> {
        let cues = film(900.0).1.into_iter();
        cues.filter(|cue| cue.start > 120.0).collect()
    }

    fn scout() -> Scout {
        let mut scout = Scout::new();
        scout.plan(Goal::Timing, &cues(), 0.0, 900.0);
        scout
    }

    fn way() -> Way {
        Way::Opened(Audio::known("http://127.0.0.1/", 0))
    }

    #[test]
    fn goes_to_places_that_the_player_does_not_have_soon() {
        let sound = Sound::default();
        let mut ahead = scout();
        let mut places = Vec::new();
        while let Some((place, length, _)) = ahead.next(&way(), &sound, 0.0, Some(PLAYS)) {
            assert_eq!(length, PIECE);
            places.push(place);
        }
        assert_eq!(places.len(), MOST_PARTS);
        assert!(
            places.iter().all(|place| (90.0..AHEAD).contains(place)),
            "{:?}",
            places
        );
        // The player has all of it already, but it is heard from the start on.
        let holds = Playing {
            held: 600.0,
            ..PLAYS
        };
        let next = |sound| scout().next(&way(), &sound, 0.0, Some(holds));
        assert_eq!(next(Sound::default()).unwrap().0, places[0]);
        assert_eq!(next(hear(&film(900.0).0, 0.0, 430.0)), None);
        // A file on this computer has nothing to wait for.
        assert!(scout().next(&way(), &sound, 0.0, None).is_some());
    }

    #[test]
    fn checks_the_whole_film() {
        let mut ahead = Scout::new();
        ahead.plan(Goal::Check, &cues(), 600.0, 900.0);
        let mut places = Vec::new();
        while let Some((place, ..)) = ahead.next(&way(), &Sound::default(), 600.0, Some(PLAYS)) {
            places.push(place);
        }
        // What is behind the viewer too, and nothing that the player gives soon.
        assert_eq!(places.len(), MOST_PARTS);
        assert!(!places.iter().any(|place| (600.0..630.0).contains(place)));
        ahead.plan(Goal::Check, &cues(), 600.0, 900.0);
        let mut all = Vec::new();
        while let Some((place, ..)) = ahead.next(&way(), &Sound::default(), 600.0, None) {
            all.push(place);
        }
        assert_eq!(all.len(), MOST_PARTS);
        assert!(all.iter().any(|place| *place < 600.0));
        assert!(all.iter().any(|place| *place > 600.0));
    }

    #[test]
    fn takes_little_from_the_film() {
        let sound = Sound::default();
        // It waits until the film is safe.
        let short = Playing { held: 3.0, ..PLAYS };
        for playing in [short, WAITS] {
            assert_eq!(at_once(Goal::Timing, &way(), Some(playing)), 0);
        }
        assert_eq!(at_once(Goal::Timing, &way(), Some(PLAYS)), 1);
        assert_eq!(at_once(Goal::Timing, &way(), None), 1);
        let big = Playing {
            bytes_per_second: 12e6,
            size: 16e9,
            ..PLAYS
        };
        let mut ahead = scout();
        let mut next = || ahead.next(&way(), &sound, 0.0, Some(big));
        assert_eq!(next().unwrap().1, PIECE);
        assert_eq!(next().unwrap().1, 20.0);
        assert_eq!(next(), None);
        // The next search may bring as much again, but not more than a part of the film.
        ahead.plan(Goal::Timing, &cues(), 0.0, 900.0);
        assert_eq!(ahead.next(&way(), &sound, 0.0, Some(big)).unwrap().2, 200e6);
        assert_eq!(ahead.next(&way(), &sound, 0.0, Some(big)), None);
    }

    /// A part that is on its way, and who sends it.
    fn underway(place: f64) -> (flume::Sender<anyhow::Result<Voices>>, Underway) {
        let (sender, part) = flume::unbounded();
        let now = Underway {
            goal: Goal::Timing,
            place,
            length: 40.0,
            heard: 0.0,
            bytes: 32e6,
            part,
        };
        (sender, now)
    }

    #[test]
    fn what_did_not_come_costs_nothing() {
        let mut ahead = scout();
        let (_sender, now) = underway(240.0);
        (ahead.bytes, ahead.all_bytes) = (32e6, 64e6);
        ahead.now.push(now);
        ahead.rest();
        assert_eq!((ahead.bytes, ahead.all_bytes), (8e6, 40e6));
    }

    #[test]
    fn follows_a_long_film_to_its_end() {
        let cues = film(7200.0).1;
        // Two hours at 8 MB a second, and the search for the timing took all that it may bring.
        let playing = Playing {
            bytes_per_second: 8e6,
            size: 7200.0 * 8e6,
            is_heard: false,
            ..PLAYS
        };
        let mut ahead = Scout::new();
        ahead.all_bytes = playing.size;
        for viewer in (0..28).map(|part| f64::from(part) * 240.0) {
            ahead.plan(Goal::Follow, &cues, viewer, 7200.0);
            let part = ahead.next(&way(), &Sound::default(), viewer, Some(playing));
            assert!(part.is_some_and(|part| part.1 == FOLLOW_PART), "{}", viewer);
        }
        ahead.plan(Goal::Timing, &cues, 0.0, 7200.0);
        assert_eq!(
            ahead.next(&way(), &Sound::default(), 0.0, Some(playing)),
            None
        );
    }

    #[test]
    fn hears_close_to_the_viewer_when_the_player_cannot_be_heard() {
        let cues = film(900.0).1;
        let next = |is_heard| {
            let mut ahead = Scout::new();
            ahead.plan(Goal::Timing, &cues, 0.0, 60.0);
            let playing = Playing { is_heard, ..PLAYS };
            ahead.next(&way(), &Sound::default(), 0.0, Some(playing))
        };
        assert_eq!(next(true), None);
        assert!(next(false).unwrap().0 < 60.0);
    }

    #[test]
    fn a_silent_part_is_passed_and_a_server_that_refuses_is_left_alone_for_a_while() {
        let fails = |ahead: &mut Scout, error: anyhow::Error| {
            let (sender, now) = underway(240.0);
            ahead.now.push(now);
            sender.send(Err(error)).unwrap();
            drop(sender);
            let way = way();
            let how = (Path::new(""), &way, false);
            // Nothing new begins while the player holds so little.
            let playing = Playing { held: 5.0, ..PLAYS };
            assert!(ahead
                .step(how, &Sound::default(), 0.0, Some(playing))
                .is_empty());
            assert!(ahead.now.is_empty());
        };
        let mut ahead = scout();
        fails(&mut ahead, anyhow::Error::from(NoSound));
        fails(
            &mut ahead,
            anyhow::anyhow!("a broken cluster").context(NoSound),
        );
        assert!(!ahead.is_refused() && ahead.places.len() == MOST_PARTS);
        (ahead.bytes, ahead.all_bytes) = (32e6, 40e6);
        fails(&mut ahead, anyhow::anyhow!("the server answered 429"));
        // The place is still worth a visit, and nothing of it came.
        assert!(ahead.is_refused() && ahead.places.last() == Some(&240.0));
        assert_eq!((ahead.bytes, ahead.all_bytes), (0.0, 8e6));
        ahead.refused_at = Some(Instant::now() - REFUSED[0]);
        assert!(!ahead.is_refused());
        for wait in REFUSED {
            ahead.refused_at = Some(Instant::now() - wait);
            fails(&mut ahead, anyhow::anyhow!("the server answered 429"));
            // Another one that was asked for at the same time.
            let refused = ahead.refused;
            fails(&mut ahead, anyhow::anyhow!("the server answered 429"));
            assert_eq!(ahead.refused, refused);
        }
        ahead.forgive();
        assert!(ahead.is_refused());
        // It stays away for minutes now, but not for the rest of the film.
        ahead.refused_at = Some(Instant::now() - Duration::from_secs(200));
        assert!(ahead.is_refused());
        ahead.refused_at = Some(Instant::now() - Duration::from_secs(301));
        assert!(!ahead.is_refused() && ahead.refused > 0);
        ahead.forgive();
        assert_eq!(ahead.refused, 0);
    }

    #[test]
    fn a_large_part_has_the_line_for_itself() {
        let heavy = Playing {
            bytes_per_second: 7e6,
            ..PLAYS
        };
        let light = Playing {
            bytes_per_second: 0.4e6,
            ..PLAYS
        };
        let map = Map::Clusters(Clusters {
            scale: 1000,
            zero: 0,
            entry: Vec::new(),
            number: 1,
            points: Vec::new(),
            end: 0,
            captions: Vec::new(),
            basket: Default::default(),
        });
        let source = Box::new(Bytes(Vec::new()));
        let way = Way::Direct(Arc::new(Direct { source, map }));
        assert_eq!(at_once(Goal::Timing, &way, Some(heavy)), 1);
        assert_eq!(at_once(Goal::Timing, &way, Some(light)), 3);
        assert_eq!(at_once(Goal::Timing, &way, None), 3);
    }

    #[test]
    fn a_part_for_that_the_time_was_too_short_is_no_refusal() {
        let way = way();
        let how = (Path::new(""), &way, false);
        let mut ahead = scout();
        let best = *ahead.places.last().unwrap();
        let (sender, now) = underway(240.0);
        ahead.now.push(now);
        sender.send(Err(TooLong.into())).unwrap();
        drop(sender);
        // Nothing new begins while the player holds so little.
        let playing = Playing { held: 5.0, ..PLAYS };
        ahead.step(how, &Sound::default(), 0.0, Some(playing));
        assert!(!ahead.is_refused() && ahead.is_narrow);
        // The others come first, and it is still worth a visit after them.
        assert_eq!(ahead.places.first(), Some(&240.0));
        assert_eq!(ahead.places.last(), Some(&best));
        // The second time it is over with that place, until there is another plan.
        let (sender, now) = underway(240.0);
        ahead.now.push(now);
        sender.send(Err(TooLong.into())).unwrap();
        drop(sender);
        ahead.step(how, &Sound::default(), 0.0, Some(playing));
        assert!(!ahead.places.contains(&240.0) && !ahead.is_refused());
        assert_eq!(ahead.places.last(), Some(&best));
    }

    /// Something came of a part, so it is heard, and its place is not asked for again.
    fn voices(start: f64) -> Voices {
        Voices {
            start,
            scores: vec![0.5; 100],
        }
    }

    #[test]
    fn a_server_that_allows_one_part_gives_one_after_the_other() {
        let way = way();
        let how = (Path::new(""), &way, false);
        let mut ahead = scout();
        let (good, first) = underway(240.0);
        let (bad, second) = underway(330.0);
        ahead.now.extend([first, second]);
        let stop = ahead.stop.clone();
        good.send(Ok(voices(240.0))).unwrap();
        bad.send(Err(anyhow::anyhow!("the server answered 429")))
            .unwrap();
        let heard = ahead.step(how, &Sound::default(), 0.0, Some(PLAYS));
        // The one that the server gives goes on.
        assert_eq!((heard.len(), ahead.now.len()), (1, 1));
        assert!(!stop.load(Ordering::Relaxed) && ahead.is_refused());
        assert_eq!(ahead.places.last(), Some(&330.0));
        // After a while there is still only one at a time.
        ahead.refused_at = Some(Instant::now() - REFUSED[0]);
        ahead.step(how, &Sound::default(), 0.0, None);
        assert_eq!(ahead.now.len(), 1);
    }

    #[test]
    fn a_part_that_just_came_is_not_asked_for_again() {
        let way = way();
        let how = (Path::new(""), &way, false);
        let mut ahead = scout();
        let place = *ahead.places.last().unwrap();
        let (sender, now) = underway(place);
        ahead.now.push(now);
        sender.send(Ok(voices(place))).unwrap();
        drop(sender);
        // The same plan again, before anybody knows what came.
        ahead.plan(Goal::Timing, &cues(), 0.0, 900.0);
        ahead.step(how, &Sound::default(), 0.0, None);
        assert!(!ahead.now.iter().any(|now| is_near(now.place, place)));
        assert!(!ahead.places.iter().any(|other| is_near(*other, place)));
    }

    #[test]
    fn hears_one_short_part_ahead_to_follow_a_film() {
        let mut ahead = Scout::new();
        ahead.plan(Goal::Follow, &cues(), 300.0, 900.0);
        let deaf = Playing {
            is_heard: false,
            ..PLAYS
        };
        let (place, length, _) = ahead
            .next(&way(), &Sound::default(), 300.0, Some(deaf))
            .unwrap();
        assert!((320.0..450.0).contains(&place) && length == FOLLOW_PART);
        assert_eq!(
            ahead.next(&way(), &Sound::default(), 300.0, Some(deaf)),
            None
        );
    }

    #[test]
    fn follows_a_small_film_with_its_share_only() {
        let film = Playing {
            is_heard: false,
            size: 1e9,
            bytes_per_second: 1e6,
            ..PLAYS
        };
        let mut ahead = Scout::new();
        let follow = |ahead: &mut Scout| {
            ahead.plan(Goal::Follow, &cues(), 300.0, 900.0);
            ahead.next(&way(), &Sound::default(), 300.0, Some(film))
        };
        assert!(follow(&mut ahead).is_some());
        ahead.followed = 1e9 * MOST_TO_FOLLOW - 1e6;
        assert!(follow(&mut ahead).is_none());
    }

    #[test]
    fn a_film_that_claims_to_have_no_end_is_planned_as_far_as_its_lines() {
        let mut scout = Scout::new();
        scout.plan(Goal::Check, &cues(), 0.0, f64::INFINITY);
        assert!(!scout.places.is_empty());
        assert!(scout.places.iter().all(|place| *place <= 900.0 + PIECE));
    }

    #[test]
    fn gives_up_when_the_film_stands_still() {
        let step = |ahead: &mut Scout, playing| {
            let way = way();
            let how = (Path::new(""), &way, false);
            ahead.step(how, &Sound::default(), 0.0, Some(playing))
        };
        for playing in [WAITS, Playing { held: 3.0, ..PLAYS }] {
            let mut ahead = scout();
            let (sender, now) = underway(240.0);
            ahead.now.push(now);
            let stop = ahead.stop.clone();
            // It is still on its way, and the film plays.
            assert!(step(&mut ahead, PLAYS).is_empty());
            assert_eq!(ahead.now.len(), 1);
            let voices = Voices {
                start: 240.0,
                scores: vec![0.5; 100],
            };
            sender.send(Ok(voices.clone())).unwrap();
            assert_eq!(step(&mut ahead, playing), [voices]);
            assert!(ahead.now.is_empty() && stop.load(Ordering::Relaxed));
            assert!(step(&mut ahead, PLAYS).is_empty() && ahead.now.is_empty());
            // When the film plays well for a while, it goes on where it was.
            assert_eq!(ahead.places.last(), Some(&240.0));
            ahead.slow_at = Some(Instant::now() - FILM_ALONE);
            step(&mut ahead, PLAYS);
            assert!(!ahead.now.is_empty());
        }
    }
}
