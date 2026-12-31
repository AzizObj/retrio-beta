//! The start or the end of the episode that plays now, as far as it was heard.

use super::{
    matching::{self, Match},
    memory::Recording,
    print::{print, seconds, steps, RATE, UNKNOWN},
};
use crate::stremio_app::held_sound::{Heard, Held};
use std::ops::Range;

/// What opens an episode ends in this part of it.
const LONGEST_START: f64 = 600.0;
/// What closes an episode starts in this part of it, and never before so much of it.
const LONGEST_END: f64 = 360.0;
const FIRST_END: f64 = 0.6;
/// The last moments may never come, because the length of a video is not exact.
const NEVER: f64 = 3.0;
/// Reading less at once is not worth it.
const SHORTEST_PART: f64 = 10.0;
const LONGEST_PART: f64 = 30.0;
/// The numbers next to the edge of a part also describe what is behind the edge.
const EDGE: usize = 4;
/// A sound that ends this close to what was not heard may go on there.
const OPEN_END: f64 = 3.0;
/// The numbers look a bit further than the sound goes. Too early is better than too late.
const EARLY: f64 = 0.3;
/// A shorter sound that two episodes share can be the one of a studio, so a longer one is waited for.
const SURE: f64 = 20.0;
/// An intro seldom starts later than this, and seldom so much follows the credits. There it has to be longer, because an
/// advertisement or a piece of music can also come again in the middle of an episode.
const LAST_USUAL_START: f64 = 300.0;
const LONGEST_USUAL_REST: f64 = 90.0;
const SURE_ELSEWHERE: f64 = 30.0;
/// How much of a sound that is known has to be there. A piece of the theme can play in any scene.
const ENOUGH: f64 = 0.6;
/// Two episodes can be compared by this much.
const WORTH_KEEPING: f64 = 120.0;

pub struct Window {
    /// How many steps of the episode are before it.
    offset: usize,
    print: Vec<u32>,
    heard: Vec<bool>,
    /// What counts as heard, but nobody knows how it sounds.
    lost: Vec<Range<usize>>,
    /// The last part that was heard, and what can belong to the same sound before and behind it.
    recent: Range<usize>,
    /// What other episodes have too. No two of them overlap.
    shared: Vec<Shared>,
    /// The names of other episodes that are in the same file as this one. They say nothing about its parts.
    same_file: Vec<String>,
}

/// In steps of the window.
#[derive(Debug, Clone, PartialEq)]
struct Shared {
    part: Range<usize>,
    /// It is a sound that the show is known for.
    known: bool,
}

impl Window {
    /// Where an episode can be opened.
    pub fn start(duration: f64) -> Self {
        Self::new(0.0..LONGEST_START.min(duration / 2.0))
    }

    /// Where an episode can be closed.
    pub fn end(duration: f64) -> Self {
        Self::new((duration - LONGEST_END).max(duration * FIRST_END)..duration - NEVER)
    }

    fn new(part: Range<f64>) -> Self {
        let offset = steps(part.start);
        let length = steps(part.end).saturating_sub(offset);
        Self {
            offset,
            print: vec![UNKNOWN; length],
            heard: vec![false; length],
            lost: Vec::new(),
            recent: 0..0,
            shared: Vec::new(),
            same_file: Vec::new(),
        }
    }

    /// The step of the window at a time of the episode.
    fn at(&self, time: f64) -> usize {
        steps(time)
            .saturating_sub(self.offset)
            .min(self.heard.len())
    }

    fn time(&self, step: usize) -> f64 {
        seconds(self.offset + step)
    }

    /// The next part worth reading, and what the player holds around it.
    pub fn next_part(&self, available: &[Held]) -> Option<(Held, Range<f64>)> {
        let end = self.time(self.heard.len());
        let edge = seconds(EDGE);
        available.iter().find_map(|held| {
            let from = self.next_silent(held.start)?;
            let to = (from + LONGEST_PART).min(held.end);
            let enough = to - from >= SHORTEST_PART.min(end - from) + edge;
            enough.then(|| (*held, (from - 2.0 * edge).max(held.start)..to))
        })
    }

    /// The first moment from `time` on that was not heard.
    fn next_silent(&self, time: f64) -> Option<f64> {
        let from = self.at(time);
        let after = self.heard.get(from..)?.iter().position(|heard| !heard)?;
        Some(self.time(from + after))
    }

    /// `sound` starts anywhere before `part`.
    pub fn add(&mut self, part: &Range<f64>, sound: &Heard) {
        // The numbers of every part have to describe the same moments.
        let first = (sound.start.max(0.0) / seconds(1)).ceil() as usize;
        let skipped = ((seconds(first) - sound.start) * RATE as f64).round() as usize;
        self.keep(
            part,
            first,
            &print(sound.samples.get(skipped..).unwrap_or_default()),
        );
    }

    /// `first` is the step of the episode that `print` starts with.
    pub(super) fn keep(&mut self, part: &Range<f64>, first: usize, print: &[u32]) {
        let from = if first == 0 { 0 } else { EDGE };
        let to = print.len().saturating_sub(EDGE);
        for (at, step) in print.iter().enumerate().take(to).skip(from) {
            let place = (first + at).checked_sub(self.offset);
            if let Some(known) = place.and_then(|place| self.print.get_mut(place)) {
                *known = *step;
            }
        }
        // This also counts where the part had no sound, because reading it again would not help.
        let end = self.at(part.end - seconds(EDGE));
        let start = self.at(part.start).min(end);
        self.heard[start..end].fill(true);
        // After a jump back, what comes behind the part was heard before it.
        let longest = steps(matching::LONGEST);
        let behind = self.heard[end..].iter().take(longest);
        let behind = behind.take_while(|heard| **heard).count();
        self.recent = start.saturating_sub(longest)..end + behind;
    }

    /// There is no sound in this part.
    pub fn skip(&mut self, part: &Range<f64>) {
        let end = self.at(part.end);
        let start = self.at(part.start).min(end);
        self.heard[start..end].fill(true);
    }

    /// Nobody can tell how this part sounds, and asking for it again would not help.
    pub fn lose(&mut self, part: &Range<f64>) {
        self.skip(part);
        self.lost.push(self.at(part.start)..self.at(part.end));
    }

    /// Whether what the player holds until `end` goes to the very end of the episode.
    pub fn is_last(&self, end: f64) -> bool {
        self.offset > 0 && end >= self.time(self.heard.len()) + seconds(EDGE)
    }

    pub fn is_complete(&self) -> bool {
        self.heard.iter().all(|heard| *heard)
    }

    /// Everything that was heard, if that is enough to compare another episode with it.
    pub fn recording(&self, name: &str) -> Option<Recording> {
        let known = self.print.iter().filter(|step| **step != UNKNOWN).count();
        // The episodes of some shows are shorter than that.
        let enough = steps(WORTH_KEEPING).min(self.print.len() * 3 / 5);
        (known >= enough).then(|| Recording::new(name, self.print.clone()))
    }

    /// How a part of the episode sounds, if all of it was heard.
    pub fn sound(&self, part: &Range<f64>) -> Option<Vec<u32>> {
        let part = self.at(part.start)..self.at(part.end);
        let print = &self.print[part.clone()];
        // Nothing can be compared with silence, or with something that is too long for a theme.
        let known = print.iter().filter(|step| **step != UNKNOWN).count();
        let is_theme = known >= steps(matching::SHORTEST) && part.len() <= steps(matching::LONGEST);
        let is_heard = self.heard[part].iter().all(|heard| *heard);
        (is_theme && is_heard).then(|| print.to_vec())
    }

    /// Looks in the last part for the sounds that the show is known for, and for anything that another episode has too.
    pub fn compare<'a>(
        &mut self,
        themes: &[Recording],
        episodes: impl Iterator<Item = &'a Recording>,
    ) {
        for theme in themes {
            let found = self.find(theme);
            let mut found = found
                .into_iter()
                .filter_map(|found| self.as_theme(found, theme.print.len()));
            // A theme plays once.
            let theme = found.next();
            self.shared.extend(theme);
        }
        for episode in episodes {
            if self.same_file.contains(&episode.name) {
                continue;
            }
            let found = self.find(episode);
            if matching::is_same_file(&found) {
                self.same_file.push(episode.name.clone());
                self.shared.retain(|shared| shared.known);
                continue;
            }
            let found = found.into_iter();
            let found: Vec<Shared> = found
                .filter(|found| self.has_end(found, episode))
                .map(|found| Shared {
                    part: found.first,
                    known: false,
                })
                .collect();
            self.shared.extend(found);
        }
        // The longest of those that overlap stays.
        self.shared
            .sort_by_key(|shared| std::cmp::Reverse(shared.part.len()));
        let mut kept: Vec<Shared> = Vec::new();
        for shared in self.shared.drain(..) {
            let same = kept.iter_mut().find(|other| {
                other.part.start < shared.part.end && shared.part.start < other.part.end
            });
            match same {
                // What is much longer than the sound that is known is something new to learn.
                Some(other) => {
                    other.known |= shared.known && shared.part.len() * 10 >= other.part.len() * 9
                }
                None => kept.push(shared),
            }
        }
        self.shared = kept;
    }

    fn find(&self, other: &Recording) -> Vec<Match> {
        let mut found = matching::shared(&self.print[self.recent.clone()], &other.print);
        for found in &mut found {
            found.first.start += self.recent.start;
            found.first.end += self.recent.start;
        }
        found
    }

    /// `length` is the one of the whole theme.
    fn as_theme(&self, Match { first, second, .. }: Match, length: usize) -> Option<Shared> {
        let is_end = length.saturating_sub(second.end) <= steps(OPEN_END);
        // It is looked at again as soon as its end was heard. The opening can be a shorter one this time.
        if !is_end && self.is_open(first.end) {
            return None;
        }
        // Somebody who jumped into the middle of it hears its end only. After other sound it is a piece of the theme in a
        // scene.
        let before = first.start.saturating_sub(steps(OPEN_END))..first.start;
        let is_cut =
            before.len() < steps(OPEN_END) || self.heard[before].iter().any(|heard| !heard);
        let is_enough = is_end && is_cut || first.len() as f64 >= length as f64 * ENOUGH;
        is_enough.then_some(Shared {
            part: first,
            known: true,
        })
    }

    /// Whether the two episodes go on differently behind the sound. Where one of them was not heard, both could be the
    /// same file, such as one with two episodes in it.
    fn has_end(&self, found: &Match, other: &Recording) -> bool {
        if self.is_open(found.first.end) {
            return false;
        }
        let is_sound = |print: &[u32]| {
            let mut next = print.iter().take(steps(OPEN_END));
            next.any(|step| *step != UNKNOWN)
        };
        let next = &other.print[found.second.end..];
        // The end of the window is also the end of the episode.
        let is_over = self.offset > 0 && next.len() < steps(1.0);
        is_over || is_sound(next) || !is_sound(&self.print[found.first.end..])
    }

    /// Whether the sound may go on behind `end`, where nothing was heard.
    fn is_open(&self, end: usize) -> bool {
        // Nothing comes behind the end of the episode.
        let next = &self.heard[end.min(self.heard.len())..];
        let is_cut = self.offset == 0 && next.len() < steps(OPEN_END);
        is_cut || next.iter().take(steps(OPEN_END)).any(|heard| !heard)
    }

    /// The sound that most likely opens or closes every episode, in seconds of the episode.
    pub fn theme(&self) -> Option<Range<f64>> {
        let theme = self.best()?;
        let is_usual = self.is_usual(theme);
        let enough = steps(if is_usual { SURE } else { SURE_ELSEWHERE });
        // A short sound near the end can be the music of any scene, and the story still goes on there.
        let is_short_intro = self.offset == 0 && is_usual && self.is_complete();
        let is_sure = theme.known || theme.part.len() >= enough || is_short_intro;
        is_sure.then(|| self.time(theme.part.start)..self.time(theme.part.end) - EARLY)
    }

    /// Whether the sound of `theme` was known before.
    pub fn is_known(&self) -> bool {
        self.best().is_some_and(|theme| theme.known)
    }

    fn best(&self) -> Option<&Shared> {
        self.shared.iter().max_by_key(|shared| {
            let known = if shared.known { 3 } else { 2 };
            let usual = if self.is_usual(shared) { 2 } else { 1 };
            shared.part.len() * known * usual
        })
    }

    /// Whether most episodes have such a part there.
    fn is_usual(&self, shared: &Shared) -> bool {
        if self.offset == 0 {
            shared.part.start < steps(LAST_USUAL_START)
        } else {
            self.heard.len() - shared.part.end < steps(LONGEST_USUAL_REST)
        }
    }

    /// Whether nothing can be heard from `time` to the end.
    pub fn is_silent_from(&self, time: f64) -> bool {
        // The music fades out, and its last moments can be missing in the episode that it was learned from.
        let rest = self.at(time + EARLY + NEVER + 1.0)..self.heard.len();
        if self.lost.iter().any(|lost| lost.end > rest.start) {
            return false;
        }
        let mut rest = self.heard[rest.clone()].iter().zip(&self.print[rest]);
        rest.all(|(heard, step)| *heard && *step == UNKNOWN)
    }
}

#[cfg(test)]
mod tests {
    use super::{
        super::{memory::Side, print::tests::music},
        *,
    };

    const THEME: u64 = 70;
    const LOGO: u64 = 80;

    /// Music that nobody else has, with other music in it: what it is, where it starts and how long it is.
    fn sound(seed: u64, length: f64, parts: &[(u64, f64, f64)]) -> Heard {
        let mut samples = music(seed, length);
        for (part, start, length) in parts {
            let start = (start * RATE as f64) as usize;
            for (to, from) in samples[start..].iter_mut().zip(music(*part, *length)) {
                *to = from;
            }
        }
        Heard {
            start: 0.0,
            samples,
        }
    }

    fn held(start: f64, end: f64) -> Held {
        Held { start, end }
    }

    /// The player gives a part that starts a bit early.
    fn give(window: &mut Window, sound: &Heard, part: &Range<f64>, side: &Side) {
        let start = (part.start - 1.013).max(0.0);
        let at = |time: f64| ((time * RATE as f64) as usize).min(sound.samples.len());
        let samples = sound.samples[at(start)..at(part.end)].to_vec();
        window.add(part, &Heard { start, samples });
        window.compare(side.themes(), side.episodes_besides("now"));
    }

    /// Hears everything that the player has until then.
    fn hear(window: &mut Window, sound: &Heard, until: f64, side: &Side) {
        while let Some((_, part)) = window.next_part(&[held(0.0, until)]) {
            give(window, sound, &part, side);
        }
    }

    /// The start of an episode of 300 seconds, which is half of it.
    fn start(sound: &Heard, until: f64, side: &Side) -> Window {
        let mut window = Window::start(300.0);
        hear(&mut window, sound, until, side);
        window
    }

    fn side(episodes: &[&Heard]) -> Side {
        let mut side = Side::default();
        for (at, sound) in episodes.iter().enumerate() {
            let window = start(sound, 170.0, &Side::default());
            side.add_episode(window.recording(&at.to_string()).unwrap());
        }
        side
    }

    fn assert_is_at(window: &Window, from: f64, to: f64) {
        let found = window.theme().expect("a theme");
        let is_there = (found.start - from).abs() < 0.6 && (found.end - to).abs() < 0.6;
        assert!(is_there, "{:?}", found);
        assert!(found.end < to + 0.2, "too late: {}", found.end);
    }

    #[test]
    fn learns_the_theme_from_two_episodes_and_knows_it_in_the_third() {
        let first = sound(1, 200.0, &[(THEME, 20.0, 30.0)]);
        let mut side = side(&[&first]);
        assert_eq!(start(&first, 170.0, &Side::default()).theme(), None);

        let second = start(&sound(3, 200.0, &[(THEME, 61.0, 30.0)]), 170.0, &side);
        assert_is_at(&second, 61.0, 91.0);
        assert!(!second.is_known());
        let theme = second.sound(&second.theme().unwrap()).unwrap();
        side.add_theme(Recording::new("1", theme));

        // Nobody has to hear more than the theme now.
        let third = start(&sound(5, 200.0, &[(THEME, 5.0, 30.0)]), 45.0, &side);
        assert_is_at(&third, 5.0, 35.0);
        assert!(third.is_known());
        let other = sound(7, 200.0, &[]);
        assert_eq!(start(&other, 170.0, &side).theme(), None);
    }

    #[test]
    fn a_short_opening_that_starts_like_the_long_one_does_not_skip_the_story() {
        let mut side = Side::default();
        let whole = sound(1, 200.0, &[(THEME, 10.0, 60.0)]);
        let window = start(&whole, 170.0, &side);
        let theme = window.sound(&(10.0..70.0)).unwrap();
        side.add_theme(Recording::new("1", theme));
        // The story goes on behind it, so nothing may lead to second 70, whenever that is asked.
        for length in [24.0, 45.0] {
            let short = sound(3, 200.0, &[(THEME, 10.0, length)]);
            for until in [26.0, 40.0, 52.0, 170.0] {
                let found = start(&short, until, &side).theme();
                assert!(found.is_none_or(|found| found.end < 10.5 + length));
            }
        }
    }

    #[test]
    fn the_logo_of_the_studio_is_not_the_intro() {
        let logo = |seed, theme| sound(seed, 200.0, &[(LOGO, 0.0, 12.0), (THEME, theme, 30.0)]);
        let side = side(&[&logo(1, 90.0)]);
        // It waits for something longer.
        assert_eq!(start(&logo(3, 60.0), 50.0, &side).theme(), None);
        assert_is_at(&start(&logo(3, 60.0), 170.0, &side), 60.0, 90.0);
    }

    #[test]
    fn finds_all_of_a_theme_that_was_left_and_opened_again_from_its_start() {
        let side = side(&[&sound(1, 200.0, &[(THEME, 60.0, 30.0)])]);
        // The person goes on in the middle of the theme, and then jumps to the start.
        let mut window = Window::start(300.0);
        let second = sound(3, 200.0, &[(THEME, 20.0, 30.0)]);
        give(&mut window, &second, &(36.0..66.0), &side);
        give(&mut window, &second, &(0.0..36.5), &side);
        assert_is_at(&window, 20.0, 50.0);
    }

    #[test]
    fn somebody_who_starts_in_the_middle_of_a_known_theme_can_skip_the_rest() {
        let mut side = Side::default();
        let window = start(&sound(1, 200.0, &[(THEME, 10.0, 40.0)]), 170.0, &side);
        side.add_theme(Recording::new("1", window.sound(&(10.0..50.0)).unwrap()));
        let mut window = Window::start(300.0);
        let second = sound(3, 200.0, &[(THEME, 20.0, 40.0)]);
        give(&mut window, &second, &(43.0..73.0), &side);
        let found = window.theme().unwrap();
        assert!((found.end - 60.0).abs() < 0.6, "{:?}", found);
    }

    #[test]
    fn does_not_believe_an_intro_that_is_cut_off() {
        let side = side(&[&sound(1, 200.0, &[(THEME, 20.0, 30.0)])]);
        // Only the first 150 seconds count in an episode of 300.
        let second = sound(3, 200.0, &[(THEME, 130.0, 30.0)]);
        assert_eq!(start(&second, 170.0, &side).theme(), None);
    }

    #[test]
    fn finds_the_credits_and_whether_something_stands_behind_them() {
        let end = |sound: &Heard, side: &Side| {
            let mut window = Window::end(500.0);
            hear(&mut window, sound, 500.0, side);
            window
        };
        let first = sound(1, 500.0, &[(THEME, 440.0, 60.0)]);
        let mut side = Side::default();
        side.add_episode(end(&first, &side).recording("1").unwrap());

        // The next one has a scene behind its credits.
        let window = end(&sound(3, 500.0, &[(THEME, 400.0, 60.0)]), &side);
        assert!(window.is_complete());
        assert_is_at(&window, 400.0, 457.0);
        assert!(!window.is_silent_from(457.0));

        // And one after it goes on without a sound.
        let mut silent = sound(5, 500.0, &[(THEME, 420.0, 60.0)]);
        silent.samples[480 * RATE as usize..].fill(0);
        let window = end(&silent, &side);
        assert!(window.is_silent_from(window.theme().unwrap().end));
        // Nobody knows that before it was heard.
        let mut window = Window::end(500.0);
        hear(&mut window, &silent, 485.0, &side);
        assert!(!window.is_silent_from(480.0));

        // Or when it could not be heard.
        let mut window = Window::end(500.0);
        hear(&mut window, &silent, 485.0, &side);
        window.lose(&(470.0..500.0));
        assert!(window.is_complete() && !window.is_silent_from(480.0));
        let mut window = Window::end(500.0);
        hear(&mut window, &silent, 485.0, &side);
        window.skip(&(470.0..500.0));
        assert!(window.is_silent_from(480.0));
    }

    #[test]
    fn an_advertisement_in_the_middle_is_not_the_intro() {
        let sound = |seed, at| sound(seed, 600.0, &[(THEME, 40.0, 21.0), (LOGO, at, 25.0)]);
        let hear_all = |sound: &Heard, side: &Side| {
            let mut window = Window::start(1200.0);
            hear(&mut window, sound, 600.0, side);
            window
        };
        let mut side = Side::default();
        side.add_episode(hear_all(&sound(1, 420.0), &side).recording("1").unwrap());
        assert_is_at(&hear_all(&sound(3, 450.0), &side), 40.0, 61.0);
    }

    #[test]
    fn a_file_with_two_episodes_is_no_intro() {
        // Somebody saw a bit of it as the first episode, and opens it again as the second one.
        let file = sound(1, 200.0, &[]);
        let mut side = Side::default();
        let mut first = Window::start(1200.0);
        hear(&mut first, &file, 140.0, &side);
        side.add_episode(first.recording("1").unwrap());
        let mut second = Window::start(1200.0);
        hear(&mut second, &file, 200.0, &side);
        assert_eq!(second.theme(), None);
    }

    #[test]
    fn the_same_file_with_a_silence_in_it_is_no_intro() {
        let mut file = sound(1, 400.0, &[]);
        file.samples[100 * RATE as usize..105 * RATE as usize].fill(0);
        file.samples[190 * RATE as usize..195 * RATE as usize].fill(0);
        let mut side = Side::default();
        let mut first = Window::start(1200.0);
        hear(&mut first, &file, 400.0, &side);
        side.add_episode(first.recording("1").unwrap());
        let mut second = Window::start(1200.0);
        hear(&mut second, &file, 400.0, &side);
        assert_eq!(second.theme(), None);
    }

    #[test]
    fn the_end_of_the_theme_in_a_scene_is_no_intro() {
        let mut side = Side::default();
        let first = sound(1, 200.0, &[(THEME, 20.0, 60.0)]);
        let theme = start(&first, 200.0, &side).sound(&(20.0..80.0)).unwrap();
        side.add_theme(Recording::new("1", theme));
        // Only the last 14 seconds of it, in the middle of the story.
        let mut second = sound(3, 200.0, &[]);
        let from = |second: usize| second * RATE as usize;
        let end = first.samples[from(66)..from(80)].to_vec();
        second.samples[from(100)..from(114)].copy_from_slice(&end);
        let window = start(&second, 150.0, &side);
        assert!(!window.is_known());
    }

    #[test]
    fn silence_is_no_theme() {
        let mut silent = sound(1, 200.0, &[]);
        silent.samples[..100 * RATE as usize].fill(0);
        let window = start(&silent, 200.0, &Side::default());
        assert_eq!(window.sound(&(10.0..60.0)), None);
        assert!(window.sound(&(110.0..160.0)).is_some());
    }

    #[test]
    fn learns_from_very_short_episodes() {
        let mut window = Window::start(180.0);
        hear(&mut window, &sound(1, 180.0, &[]), 180.0, &Side::default());
        assert!(window.recording("1").is_some());
    }

    #[test]
    fn a_short_sound_near_the_end_is_not_the_credits() {
        let sound = |seed, at| sound(seed, 500.0, &[(THEME, at, 14.0)]);
        let end = |sound: &Heard, side: &Side| {
            let mut window = Window::end(500.0);
            hear(&mut window, sound, 500.0, side);
            window
        };
        let mut side = Side::default();
        side.add_episode(end(&sound(1, 330.0), &side).recording("1").unwrap());
        let window = end(&sound(3, 350.0), &side);
        assert!(window.is_complete());
        assert_eq!(window.theme(), None);
    }

    #[test]
    fn an_episode_that_was_left_early_still_teaches() {
        let long = sound(1, 200.0, &[(THEME, 20.0, 30.0)]);
        assert_eq!(start(&long, 60.0, &Side::default()).recording("1"), None);
        let mut window = Window::start(1200.0);
        hear(&mut window, &long, 150.0, &Side::default());
        assert!(!window.is_complete());
        assert!(window.recording("1").is_some());
    }

    #[test]
    fn waits_until_the_player_has_enough() {
        let window = Window::start(300.0);
        assert_eq!(window.next_part(&[]), None);
        assert_eq!(window.next_part(&[held(0.0, 9.0)]), None);
        let all = held(0.0, 25.0);
        assert_eq!(window.next_part(&[all]), Some((all, 0.0..25.0)));
        assert_eq!(window.next_part(&[held(200.0, 300.0)]), None);
    }

    #[test]
    fn hears_the_end_only_when_the_player_has_it() {
        let window = Window::end(1000.0);
        assert_eq!(window.next_part(&[held(0.0, 630.0)]), None);
        let (_, part) = window.next_part(&[held(500.0, 700.0)]).unwrap();
        assert!(
            (part.start - 639.5).abs() < 0.2 && (part.end - 670.0).abs() < 0.2,
            "{:?}",
            part
        );
        let (_, part) = window.next_part(&[held(985.0, 1000.0)]).unwrap();
        assert_eq!(part.end, 1000.0);
    }

    #[test]
    fn goes_on_behind_a_part_without_sound() {
        let mut window = Window::start(300.0);
        let samples = Vec::new();
        window.add(
            &(0.0..30.0),
            &Heard {
                start: 0.0,
                samples,
            },
        );
        let (_, next) = window.next_part(&[held(0.0, 80.0)]).unwrap();
        assert!(next.start > 28.0 && next.end > 55.0, "{:?}", next);
        assert_eq!(window.recording("1"), None);
    }
}
