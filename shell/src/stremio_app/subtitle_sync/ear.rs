//! Hears a video. What the player has downloaded already costs nothing, so that is heard first.

use super::{
    audio::{self, Audio, RATE},
    direct::{Direct, HeldSound, Keeper, Part, HELD_AT_ONCE},
    talk::{Sound, Voices},
};
use crate::stremio_app::{
    held_sound::{self, around, Held},
    local_file,
};
use libmpv2::Mpv;
use std::{
    ops::Range,
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
    sync::Arc,
    time::{Duration, Instant},
};

/// The detector needs a moment to get used to a sound.
pub const WARM_UP: f64 = 1.0;
/// How far ahead of the viewer a file on this computer is read.
const AHEAD: f64 = 240.0;
const PART: f64 = 60.0;
const PART_TIMEOUT: Duration = Duration::from_secs(60);
/// So much is taken at once, in seconds. More would keep everything else waiting.
const MOST_AT_ONCE: f64 = 40.0;
/// A part that its keeper could not give is left alone for so long. Asking for it again and again would only cost, and
/// a part that is asked for too late was seen already.
const LEAVE: Duration = Duration::from_secs(8);
/// What the keeper does not have it only gets when the player reads it once more.
const LEAVE_GONE: Duration = Duration::from_secs(20);
/// The rest of a part of which something came is there soon.
const LEAVE_REST: Duration = Duration::from_secs(2);
/// A part that came whole and has no sound in it has none the next time either. It is looked at again only to be sure.
const LEAVE_SILENT: Duration = Duration::from_secs(600);

/// A part of what the player holds that gave no sound, and until when it is not asked for.
struct Left {
    part: Range<f64>,
    until: Instant,
    /// The keeper did not have its start any more.
    is_gone: bool,
}

/// After so many silent parts the speaker in the middle is probably empty in the whole film.
const EMPTY_CENTER: u32 = 3;
/// A film can also begin with minutes of music only, so one part out of so many tries that speaker again.
const CENTER_AGAIN: u32 = 6;

/// Films have the voices in the speaker in the middle, but some leave it empty. It is also silent in a part where nobody
/// talks, so only several such parts next to each other say that it is empty.
#[derive(Default)]
struct Center {
    silent: u32,
    /// The part was silent there, so it is heard again from all speakers.
    is_doubted: bool,
}

impl Center {
    fn is_heard(&self, channels: i64) -> bool {
        let is_likely = self.silent < EMPTY_CENTER || self.silent % CENTER_AGAIN == 0;
        channels >= 5 && !self.is_doubted && is_likely
    }

    /// Whether the part has to be heard again, from all speakers.
    fn doubts(&mut self, is_silent: bool) -> bool {
        self.is_doubted = is_silent;
        self.silent = if is_silent { self.silent + 1 } else { 0 };
        is_silent
    }

    /// A part was heard from all speakers.
    fn passed(&mut self) {
        // The one that was doubted is counted already.
        if !std::mem::take(&mut self.is_doubted) && self.silent >= EMPTY_CENTER {
            self.silent += 1;
        }
    }
}

/// The sound of a part that its keeper gave.
struct Taken {
    part: Part,
    wanted: Range<f64>,
    /// Where what came ends.
    end: f64,
    /// The first moment of it that was not heard before.
    from: f64,
    /// It starts a moment before what is new, so that the detector is used to the sound by then.
    is_warm: bool,
    /// Its end did not come.
    is_cut: bool,
}

pub struct Ear {
    mpv: Option<Arc<Mpv>>,
    url: String,
    audio_track: usize,
    center: Center,
    /// Where the sound ended although there was more of the video.
    end: Option<f64>,
    left: Vec<Left>,
    file: Option<Audio>,
    /// What the player holds was there the last time that it was asked for.
    is_given: bool,
}

impl Ear {
    pub fn new(mpv: Option<Arc<Mpv>>, url: &str, audio_track: usize) -> Self {
        Self {
            mpv,
            url: url.to_owned(),
            audio_track,
            center: Center::default(),
            end: None,
            left: Vec::new(),
            file: None,
            is_given: Keeper::of(url).is_some(),
        }
    }

    /// Whether what the player holds can be heard, as far as that is known.
    pub fn can_hear(&self) -> bool {
        self.is_given
    }

    /// Hears what can be heard now and was not heard before, when it is at least `least` seconds.
    #[allow(clippy::too_many_arguments)]
    pub fn hear(
        &mut self,
        tools: &Path,
        sound: &Sound,
        viewer: Option<f64>,
        duration: f64,
        least: f64,
        direct: Option<&Direct>,
        cancelled: &AtomicBool,
    ) -> anyhow::Result<Option<Voices>> {
        if local_file::path(&self.url).is_some() {
            return self.hear_file(tools, sound, viewer.unwrap_or(0.0), duration, cancelled);
        }
        // Nothing is downloaded only to hear it: the player has it already, and somebody keeps that.
        let (Some(mpv), Some(direct), Some(keeper)) =
            (self.mpv.clone(), direct, Keeper::of(&self.url))
        else {
            self.is_given = false;
            return Ok(None);
        };
        let Some(held) = around(&held_sound::held(&mpv)?, viewer) else {
            return Ok(None);
        };
        let now = Instant::now();
        let Some(taken) = self.take(direct, &keeper, held, sound, least, now)? else {
            return Ok(None);
        };
        let channels = mpv
            .get_property::<i64>("current-tracks/audio/demux-channel-count")
            .unwrap_or(2);
        let center = self.center.is_heard(channels);
        let heard = match audio::held(tools, taken.part, RATE, center, cancelled) {
            Ok(heard) => heard,
            Err(error) => {
                if !cancelled.load(Ordering::Relaxed) {
                    self.leave(taken.wanted, now + LEAVE);
                }
                return Err(error);
            }
        };
        if center {
            if self.center.doubts(audio::is_silent(&heard.samples)) {
                return Ok(None);
            }
        } else {
            self.center.passed();
        }
        let mut voices = audio::hear(heard.start, &heard.samples);
        if taken.is_warm {
            voices = after_warm_up(voices, held.start);
        }
        let until = voices.start + voices.length();
        if taken.is_cut && until < taken.from + WARM_UP {
            // Only the sound before it came, and that was heard already.
            self.is_given = false;
            self.leave_gone(taken.wanted.start, taken.from, taken.end, least, now);
            return Ok(None);
        }
        self.look_closer(taken.from, least);
        if taken.is_cut {
            let rest = until.clamp(taken.from, taken.wanted.end)..taken.wanted.end;
            self.leave(rest, now + LEAVE_REST);
            return Ok(Some(voices));
        }
        self.leave_silence(taken.from, &taken.wanted, &voices, now);
        self.end = (taken.wanted.end - until > least).then_some(until);
        Ok(Some(voices))
    }

    /// Where a part that came whole has no sound, the same question finds none either: before its first sound, or all
    /// of it when the sound ends where it began.
    fn leave_silence(&mut self, from: f64, wanted: &Range<f64>, voices: &Voices, now: Instant) {
        if voices.start + voices.length() - from < WARM_UP {
            self.leave(wanted.clone(), now + LEAVE_SILENT);
        } else if voices.start - from >= WARM_UP {
            self.leave(from..voices.start, now + LEAVE_SILENT);
        }
    }

    /// Asks for the next part that the player holds and that was not heard, in the order of the film.
    fn take(
        &mut self,
        direct: &Direct,
        keeper: &Keeper,
        held: Held,
        sound: &Sound,
        least: f64,
        now: Instant,
    ) -> anyhow::Result<Option<Taken>> {
        let Some(held) = direct.arrived(held) else {
            return Ok(None);
        };
        // What ends after what is held now is something that the player got again, after a jump back.
        self.left
            .retain(|left| now < left.until && left.part.end <= held.end);
        let Some(mut from) = sound.missing(held.start, held.end) else {
            return Ok(None);
        };
        // It ends where the next part begins that was left. That one is passed, and so is what lies before it when
        // that is too short to be asked for: it must not stand in the way of all that comes after.
        let end = loop {
            let ahead = self.left.iter().map(|left| &left.part);
            let next = ahead
                .filter(|part| part.end > from)
                .min_by(|one, other| one.start.total_cmp(&other.start));
            // A part is read from the cluster before it, and that one may be what the keeper did not have.
            match next.map(|part| (direct.before(part.start), part.end)) {
                Some((start, after)) if start - from < least => {
                    match sound.missing(after, held.end) {
                        Some(missing) => from = missing.max(after),
                        None => return Ok(None),
                    }
                }
                Some((start, _)) => break start.min(from + MOST_AT_ONCE),
                None => break held.end.min(from + MOST_AT_ONCE),
            }
        };
        let is_at_the_end = |end: f64| (from - end).abs() < 1.0 && held.end - end < 2.0 * least;
        if end - from < least || self.end.is_some_and(is_at_the_end) {
            return Ok(None);
        }
        let first = (from - WARM_UP).max(held.start);
        let wanted = first..end;
        let fits = direct.within(keeper, wanted.clone(), HELD_AT_ONCE);
        self.is_given = false;
        let Some(wanted) = fits.filter(|part| part.end - from >= 2.0 * WARM_UP) else {
            self.leave(wanted, now + LEAVE);
            return Ok(None);
        };
        let kept = direct.kept(keeper, &wanted);
        let is_cut = matches!(kept, Ok(HeldSound::Cut(_)));
        self.is_given = is_cut || matches!(kept, Ok(HeldSound::Sound(_) | HeldSound::Silent));
        match kept {
            Ok(HeldSound::Sound(part) | HeldSound::Cut(part)) => Ok(Some(Taken {
                part,
                end: held.end,
                from,
                is_warm: first > held.start,
                is_cut,
                wanted,
            })),
            Ok(HeldSound::Silent) => {
                self.leave(wanted, now + LEAVE_SILENT);
                Ok(None)
            }
            Ok(HeldSound::Gone) => {
                self.leave_gone(wanted.start, from, held.end, least, now);
                Ok(None)
            }
            Err(error) => {
                self.leave(wanted, now + LEAVE);
                Err(error)
            }
        }
    }

    /// What was heard until now was the sound of another file.
    pub fn start_again(&mut self) {
        self.left.clear();
        (self.end, self.center) = (None, Center::default());
    }

    fn leave(&mut self, part: Range<f64>, until: Instant) {
        self.left.push(Left {
            part,
            until,
            is_gone: false,
        });
    }

    /// The keeper gives nothing when it has no start of a part, and can have most of the rest. Each time in a row twice
    /// as much is left out, but the last part of all is always asked for: it is what the viewer sees next.
    fn leave_gone(&mut self, start: f64, from: f64, end: f64, least: f64, now: Instant) {
        let before = self
            .gone_until(from)
            .map(|left| left.part.end - left.part.start);
        let last = end - least - WARM_UP;
        let next = from + before.map_or(least, |before| 2.0 * before);
        self.left.push(Left {
            part: start..if last - from >= WARM_UP {
                next.min(last)
            } else {
                end
            },
            until: now + LEAVE_GONE,
            is_gone: true,
        });
    }

    /// There is sound again. What was left out right before it can have been too much.
    fn look_closer(&mut self, from: f64, least: f64) {
        if let Some(left) = self.gone_until(from) {
            if left.part.end - left.part.start > 2.0 * least {
                left.part.end = left.part.start + least;
            }
        }
    }

    fn gone_until(&mut self, from: f64) -> Option<&mut Left> {
        let mut left = self.left.iter_mut().rev();
        left.find(|left| left.is_gone && (left.part.end - from).abs() < 0.01)
    }

    fn hear_file(
        &mut self,
        tools: &Path,
        sound: &Sound,
        viewer: f64,
        duration: f64,
        cancelled: &AtomicBool,
    ) -> anyhow::Result<Option<Voices>> {
        let until = (viewer + AHEAD).min(duration);
        let Some(from) = sound.missing((viewer - PART).max(0.0), until) else {
            return Ok(None);
        };
        if self.end.is_some_and(|end| from >= end - 1.0) || until - from < 1.0 {
            return Ok(None);
        }
        let audio = match &self.file {
            Some(audio) => audio.clone(),
            None => self
                .file
                .insert(Audio::open(tools, &self.url, self.audio_track, cancelled)?)
                .clone(),
        };
        let start = (from - WARM_UP).max(0.0);
        let samples = audio.samples(tools, start, PART + WARM_UP, PART_TIMEOUT, cancelled)?;
        let voices = after_warm_up(audio::hear(start, &samples), 0.0);
        if voices.length() < 1.0 {
            self.end = Some(from);
            return Ok(None);
        }
        Ok(Some(voices))
    }
}

/// Drops the first moments, unless there is nothing before them.
pub fn after_warm_up(mut voices: Voices, first: f64) -> Voices {
    if voices.start > first {
        let moments = ((WARM_UP * 0.8 / audio::HOP) as usize).min(voices.scores.len());
        voices.scores.drain(..moments);
        voices.start += moments as f64 * audio::HOP;
    }
    voices
}

#[cfg(test)]
mod tests {
    use super::{
        super::direct::tests::{film, Answer},
        *,
    };

    fn ear() -> Ear {
        Ear::new(None, "http://127.0.0.1/film", 0)
    }

    #[test]
    fn gives_the_speaker_in_the_middle_up_only_after_several_silent_parts() {
        let mut center = Center::default();
        assert!(!center.is_heard(2) && center.is_heard(6));
        // Nobody talks in this part. It is heard again from all speakers, and the next one is not.
        for _ in 1..EMPTY_CENTER {
            assert!(center.doubts(true));
            assert!(!center.is_heard(6));
            center.passed();
            assert!(center.is_heard(6));
        }
        assert!(!center.doubts(false) && center.silent == 0);
        for _ in 0..EMPTY_CENTER {
            assert!(center.doubts(true));
            center.passed();
        }
        assert!(!center.is_heard(6));
    }

    #[test]
    fn finds_the_voices_in_the_middle_after_a_long_beginning_with_music_only() {
        let mut center = Center::default();
        let parts = (0..30).map(|part| {
            let is_silent = part < 20;
            let is_heard = center.is_heard(6);
            if is_heard && center.doubts(is_silent) {
                assert!(!center.is_heard(6));
            }
            if !is_heard || is_silent {
                center.passed();
            }
            is_heard
        });
        let parts: Vec<bool> = parts.collect();
        // While it is empty it costs little, and once somebody talks there it is soon the only one that is heard.
        assert!(parts[3..20].iter().filter(|heard| **heard).count() <= 3);
        assert!(parts[26..].iter().all(|heard| *heard));
    }

    #[test]
    fn hears_what_is_held_in_the_order_of_the_film() {
        let (keeper, direct, held, asked) = film(&[]);
        let (mut ear, mut sound, now) = (ear(), Sound::default(), Instant::now());
        // Nothing of it came whole yet, and then too little.
        for end in [3.0, 8.9] {
            let held = Held { end, ..held };
            assert!(ear
                .take(&direct, &keeper, held, &sound, 8.0, now)
                .unwrap()
                .is_none());
        }
        assert_eq!(asked.load(Ordering::SeqCst), 0);
        let part = Held { end: 20.0, ..held };
        let taken = ear
            .take(&direct, &keeper, part, &sound, 8.0, now)
            .unwrap()
            .unwrap();
        assert!(!taken.is_warm && taken.part.start == 0.0);
        assert!(taken.wanted == (0.0..19.0) && !taken.is_cut);
        sound.add(&Voices {
            start: 0.0,
            scores: vec![0.5; (18.9 / audio::HOP) as usize],
        });
        // Only what is new, and a moment before it.
        assert!(ear
            .take(&direct, &keeper, part, &sound, 8.0, now)
            .unwrap()
            .is_none());
        let taken = ear
            .take(&direct, &keeper, held, &sound, 8.0, now)
            .unwrap()
            .unwrap();
        assert!(taken.is_warm && (taken.wanted.start - 17.9).abs() < 0.05);
        assert_eq!(taken.wanted.end, 39.0);
        assert_eq!(asked.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn goes_on_behind_what_the_engine_holds_no_more() {
        let (keeper, direct, held, asked) = film(&[Answer::Gone, Answer::Whole, Answer::BreaksOff]);
        let (mut ear, sound, now) = (ear(), Sound::default(), Instant::now());
        let part = Held { end: 20.0, ..held };
        assert!(ear
            .take(&direct, &keeper, part, &sound, 8.0, now)
            .unwrap()
            .is_none());
        assert_eq!(asked.load(Ordering::SeqCst), 1);
        // Only its start is left out, and what comes after that is there.
        let taken = ear
            .take(&direct, &keeper, part, &sound, 8.0, now)
            .unwrap()
            .unwrap();
        assert!(taken.is_warm && (taken.wanted.start - 7.0).abs() < 0.05);
        assert_eq!(taken.wanted.end, 19.0);
        // Later the player may hold it again, and what is there of it is heard.
        let later = now + LEAVE_GONE;
        let taken = ear
            .take(&direct, &keeper, held, &sound, 8.0, later)
            .unwrap()
            .unwrap();
        assert!(taken.is_cut && taken.wanted == (0.0..39.0) && ear.can_hear());
        assert_eq!(asked.load(Ordering::SeqCst), 3);
        // After a jump back the player downloads it again.
        let again = Held { end: 12.0, ..held };
        let taken = ear
            .take(&direct, &keeper, again, &sound, 8.0, later)
            .unwrap()
            .unwrap();
        assert_eq!(taken.wanted, 0.0..11.0);
        assert_eq!(asked.load(Ordering::SeqCst), 4);
    }

    #[test]
    fn gets_past_a_long_part_that_the_engine_holds_no_more() {
        let (keeper, direct, held, asked) = film(&[Answer::Gone, Answer::Gone, Answer::Whole]);
        let (mut ear, sound, now) = (ear(), Sound::default(), Instant::now());
        let take = |ear: &mut Ear| ear.take(&direct, &keeper, held, &sound, 4.0, now).unwrap();
        assert!(take(&mut ear).is_none());
        assert!(take(&mut ear).is_none());
        // The second time twice as much is left out: 4 seconds, and then 8 more.
        let taken = take(&mut ear).unwrap();
        assert!((taken.from - 12.0).abs() < 1.1, "{}", taken.from);
        ear.look_closer(taken.from, 4.0);
        // That was more than needed perhaps, so the second half of it is looked at too.
        let taken = take(&mut ear).unwrap();
        assert!((taken.from - 7.0).abs() < 1.1, "{}", taken.from);
        assert_eq!(asked.load(Ordering::SeqCst), 4);
    }

    #[test]
    fn always_asks_for_the_last_part_too() {
        let (keeper, direct, held, _) =
            film(&[Answer::Gone, Answer::Gone, Answer::Gone, Answer::Whole]);
        let (mut ear, sound, now) = (ear(), Sound::default(), Instant::now());
        let mut asked = Vec::new();
        for _ in 0..4 {
            let taken = ear.take(&direct, &keeper, held, &sound, 7.0, now).unwrap();
            asked.push(taken.map(|taken| taken.from));
        }
        // 7 seconds, then 14, and then everything but the last part.
        assert!(asked[..3].iter().all(Option::is_none));
        assert!(asked[3].is_some_and(|from| from > 28.0 && held.end - from > 7.0));
        // A short part is not given up at once either, and in the end nothing of it is left to ask for.
        for (from, until) in [(0.0, 9.0), (9.0, 20.0)] {
            ear.leave_gone(from, from, 20.0, 10.0, now);
            assert_eq!(ear.left.last().unwrap().part, from..until);
        }
        // Later it all begins again with small steps.
        let later = now + LEAVE_GONE;
        ear.left.retain(|left| later < left.until);
        ear.leave_gone(0.0, 0.0, held.end, 7.0, later);
        assert_eq!(ear.left.last().unwrap().part, 0.0..7.0);
    }

    #[test]
    fn hears_at_once_what_the_player_got_after_a_jump() {
        // The engine holds the film only from the cluster at 8, where the player jumped to.
        let (keeper, direct, held, asked) = film(&[Answer::Since(2)]);
        let (mut ear, sound, now) = (ear(), Sound::default(), Instant::now());
        let held = Held {
            start: 8.02,
            ..held
        };
        let taken = ear
            .take(&direct, &keeper, held, &sound, 8.0, now)
            .unwrap()
            .unwrap();
        assert!(!taken.is_warm && (taken.wanted.start - 9.001).abs() < 1e-6);
        assert!((taken.part.start - 9.001).abs() < 0.1);
        assert_eq!(asked.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn does_not_ask_again_where_a_part_has_no_sound() {
        let (keeper, direct, held, asked) = film(&[]);
        let (mut ear, mut sound, now) = (ear(), Sound::default(), Instant::now());
        let part = Held { end: 20.0, ..held };
        let voices = |start: f64, end: f64| Voices {
            start,
            scores: vec![0.5; ((end - start) / audio::HOP) as usize],
        };
        // The sound of the film starts two seconds late.
        let taken = ear
            .take(&direct, &keeper, part, &sound, 8.0, now)
            .unwrap()
            .unwrap();
        let heard = voices(2.0, 18.9);
        sound.add(&heard);
        ear.leave_silence(taken.from, &taken.wanted, &heard, now);
        assert!(ear
            .take(&direct, &keeper, part, &sound, 8.0, now)
            .unwrap()
            .is_none());
        // And it ends before the picture does: the rest is asked for once.
        let taken = ear
            .take(&direct, &keeper, held, &sound, 8.0, now)
            .unwrap()
            .unwrap();
        assert!((taken.from - 18.9).abs() < 0.05);
        ear.leave_silence(taken.from, &taken.wanted, &voices(17.9, 19.0), now);
        assert!(ear
            .take(&direct, &keeper, held, &sound, 8.0, now)
            .unwrap()
            .is_none());
        assert_eq!(asked.load(Ordering::SeqCst), 2);
        // Much later it is looked at once more, to be sure.
        let later = now + LEAVE_SILENT;
        assert!(ear
            .take(&direct, &keeper, part, &sound, 8.0, later)
            .unwrap()
            .is_some());
    }

    #[test]
    fn hears_what_the_player_got_before_a_part_that_was_left() {
        let (keeper, direct, held, asked) = film(&[Answer::Gone]);
        let (mut ear, sound, now) = (ear(), Sound::default(), Instant::now());
        // The player jumped to 16, and the engine had not kept that.
        let jumped = Held {
            start: 16.0,
            ..held
        };
        assert!(ear
            .take(&direct, &keeper, jumped, &sound, 8.0, now)
            .unwrap()
            .is_none());
        // Then it jumped back to the start, and what it got there reaches what it had: one range now.
        let taken = ear
            .take(&direct, &keeper, held, &sound, 8.0, now)
            .unwrap()
            .unwrap();
        // It ends before the cluster that the part which was left is read from: that one may be what is gone.
        assert!(taken.wanted.start == 0.0 && (taken.wanted.end - 14.999).abs() < 1e-6);
        assert_eq!(asked.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn a_short_part_before_one_that_was_left_does_not_stand_in_the_way() {
        let (keeper, direct, held, asked) = film(&[]);
        let (mut ear, sound, now) = (ear(), Sound::default(), Instant::now());
        // Five seconds are too few to ask for, and what follows them has no sound.
        ear.leave(5.0..12.0, now + LEAVE_SILENT);
        let taken = ear
            .take(&direct, &keeper, held, &sound, 8.0, now)
            .unwrap()
            .unwrap();
        assert!(taken.from == 12.0 && (taken.wanted.start - 11.0).abs() < 1e-6);
        assert_eq!(asked.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn never_opens_a_network_file_without_the_player() {
        let heard = ear().hear(
            Path::new(""),
            &Sound::default(),
            None,
            600.0,
            8.0,
            None,
            &AtomicBool::new(false),
        );
        assert!(heard.unwrap().is_none());
    }

    #[test]
    fn takes_the_range_around_the_viewer() {
        let ranges = [(0.0, 60.0), (600.0, 700.0)].map(|(start, end)| Held { start, end });
        assert_eq!(around(&ranges, Some(30.0)), Some(ranges[0]));
        assert_eq!(around(&ranges, Some(599.5)), Some(ranges[1]));
        assert_eq!(around(&ranges, Some(300.0)), None);
        assert_eq!(around(&ranges, None), Some(ranges[1]));
        assert_eq!(around(&[], None), None);
    }

    #[test]
    fn drops_the_first_moments_only_after_a_start_in_the_middle() {
        let voices = Voices {
            start: 10.0,
            scores: vec![0.5; 100],
        };
        assert_eq!(after_warm_up(voices.clone(), 10.0), voices);
        let dropped = after_warm_up(voices, 0.0);
        assert_eq!(dropped.scores.len(), 50);
        assert!((dropped.start - 10.8).abs() < 1e-9);
    }
}
