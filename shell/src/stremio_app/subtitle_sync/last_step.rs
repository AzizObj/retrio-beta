//! The last small step of the sync. The subtitles inside a file are the best answer, but in some files all of them come a
//! quarter of a second before the talk. No single line shows that: near most of them more than one voice begins, or none
//! does clearly. So every line says how likely a talk begins at each moment around it, and the distance that most of the
//! lines share is the one. A minute or two of talk is enough for it.

use super::{
    audio::HOP,
    talk::{Sound, Voices},
    Cue,
};

/// A line counts when nothing was on screen for so long before it, in seconds.
const PAUSE: f64 = 0.12;
/// So many moments around a line are looked at, to each side: 0.7 seconds.
const AROUND: usize = 44;
/// The distances between a line and its talk that can be, to each side: half a second.
const FARTHEST: usize = 31;
/// A talk begins after so many quiet moments and before so many loud ones.
const QUIET: usize = 16;
const LOUD: usize = 14;
/// Moments next to each other say nearly the same, so each of them counts only for this much.
const COUNTS: f64 = 0.35;
/// People place a line this exactly, in seconds, and so many lines have another voice near them or none.
const EXACT: f64 = 0.09;
const ODD: f64 = 0.35;

/// Fewer lines than this say nothing yet.
const LEAST: usize = 8;
/// The two halves of what was heard have to agree up to this and their own doubts, in seconds.
const HALVES: f64 = 0.08;
/// Lines that open between these times before the talk look right, in seconds. People make them so.
const LATEST: f64 = -0.02;
const EARLIEST: f64 = 0.1;
/// The first step has to be larger than this, and another one than that, so the lines don't go back and forth.
const FIRST: f64 = 0.06;
const ANOTHER: f64 = 0.1;
/// How sure the distance has to be before the lines move, and the least that single lines differ, in seconds.
const SURE: f64 = 2.0;
const LEAST_SPREAD: f64 = 0.12;

/// How likely each distance is for one line, from half a second before it to half a second after.
type Chances = [f64; 2 * FARTHEST + 1];

/// How long before the talk the lines open, in seconds.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Lead {
    middle: f64,
    doubt: f64,
}

impl Lead {
    /// Nothing when the lines and the talk don't tell it clearly.
    pub fn of(cues: &[Cue], sound: &Sound) -> Option<Self> {
        let lines = openings(cues);
        let shapes = shapes();
        let parts = sound.parts();
        let mut heard: Vec<Chances> = Vec::new();
        for part in &parts {
            heard.extend(
                lines
                    .iter()
                    .filter_map(|line| chances(*line, part, &shapes)),
            );
        }
        if heard.len() < LEAST {
            return None;
        }
        let (middle, spread) = shared(&heard);
        let (first, second) = heard.split_at(heard.len() / 2);
        let ((first, one), (second, other)) = (shared(first), shared(second));
        let is_clear = (first - second).abs() <= HALVES + one + other;
        is_clear.then(|| Self {
            middle,
            doubt: SURE * spread.max(LEAST_SPREAD / (heard.len() as f64).sqrt()),
        })
    }

    /// How much later the lines have to be, in seconds, when they are already so much later.
    pub fn step(self, now: Option<f64>) -> f64 {
        let worth = if now.is_some() { ANOTHER } else { FIRST };
        let now = now.unwrap_or(0.0);
        let is_right = (LATEST..=EARLIEST).contains(&(self.middle - now));
        // As small as it can be, so a step that was wrong is taken back whole.
        let step = self.middle - self.middle.clamp(LATEST, EARLIEST);
        if is_right || (step - now).abs() < worth + self.doubt {
            now
        } else {
            step
        }
    }
}

/// When the lines open that come after a pause. The lines are in order.
fn openings(cues: &[Cue]) -> Vec<f64> {
    let mut end = f64::MIN;
    let openings = cues.iter().filter_map(|cue| {
        let is_opening = cue.end > cue.start && cue.start - end >= PAUSE;
        end = end.max(cue.end);
        is_opening.then_some(cue.start)
    });
    openings.collect()
}

/// For every distance, how near each moment around a line is to it.
fn shapes() -> Vec<Vec<f64>> {
    let shape = |distance: usize| {
        let near = |moment: usize| {
            let away = (moment as f64 - AROUND as f64) - (distance as f64 - FARTHEST as f64);
            (-0.5 * (away * HOP / EXACT).powi(2)).exp()
        };
        let whole: f64 = (0..=2 * AROUND).map(near).sum();
        (0..=2 * AROUND)
            .map(|moment| near(moment) / whole)
            .collect()
    };
    (0..=2 * FARTHEST).map(shape).collect()
}

/// How likely each distance is for one line, as logarithms. Nothing when not all of its surroundings were heard.
fn chances(line: f64, part: &Voices, shapes: &[Vec<f64>]) -> Option<Chances> {
    let middle = ((line - part.start) / HOP).round();
    let from = middle - (AROUND + QUIET) as f64;
    if from < 0.0 {
        return None;
    }
    let from = from as usize;
    let around = part.scores.get(from..from + QUIET + 2 * AROUND + LOUD)?;
    let begins = |around: &[f32]| {
        let (quiet, loud) = around.split_at(QUIET);
        let sure = |score: &f32| f64::from(*score).clamp(0.03, 0.97);
        let quiet: f64 = quiet.iter().map(|score| (1.0 - sure(score)).ln()).sum();
        let loud: f64 = loud.iter().map(|score| sure(score).ln()).sum();
        (COUNTS * (quiet + loud)).exp()
    };
    let begins: Vec<f64> = around.windows(QUIET + LOUD).map(begins).collect();
    let anywhere = begins.iter().sum::<f64>() / begins.len() as f64;
    let mut chances = [0.0; 2 * FARTHEST + 1];
    for (chance, shape) in chances.iter_mut().zip(shapes) {
        let here: f64 = shape
            .iter()
            .zip(&begins)
            .map(|(near, one)| near * one)
            .sum();
        *chance = ((1.0 - ODD) * here + ODD * anywhere + 1e-4).ln();
    }
    Some(chances)
}

/// The distance that the lines share, and how far it can be from that, in seconds.
fn shared(lines: &[Chances]) -> (f64, f64) {
    let mut all = [0.0; 2 * FARTHEST + 1];
    for line in lines {
        for (sum, chance) in all.iter_mut().zip(line) {
            *sum += chance;
        }
    }
    let most = all.iter().copied().fold(f64::MIN, f64::max);
    let distances = || {
        let chances = all.iter().map(|chance| (chance - most).exp());
        chances
            .enumerate()
            .map(|(index, chance)| ((index as f64 - FARTHEST as f64) * HOP, chance))
    };
    let whole: f64 = distances().map(|(_, chance)| chance).sum();
    let middle = distances().map(|(one, chance)| one * chance).sum::<f64>() / whole;
    let spread = distances().map(|(one, chance)| (one - middle).powi(2) * chance);
    (middle, (spread.sum::<f64>() / whole).sqrt())
}

#[cfg(test)]
mod tests {
    use super::super::talk::tests::{film, hear};
    use super::*;

    fn moved(cues: &[Cue], by: f64) -> Vec<Cue> {
        let cues = cues.iter();
        cues.map(|cue| Cue::new(cue.start + by, cue.end + by))
            .collect()
    }

    #[test]
    fn brings_lines_to_the_talk_and_leaves_good_ones() {
        let (voices, cues) = film(900.0);
        let sound = hear(&voices, 0.0, 900.0);
        for (by, right) in [
            (-0.25, 0.15),
            (0.3, -0.28),
            (0.0, 0.0),
            (-0.1, 0.0),
            (0.05, 0.0),
        ] {
            let lead = Lead::of(&moved(&cues, by), &sound).unwrap();
            let step = lead.step(None);
            assert!((step - right).abs() < 0.03, "{}: {}", by, step);
            // Lines that made the step are where they belong.
            assert_eq!(lead.step(Some(step)), step);
        }
    }

    #[test]
    fn makes_another_step_only_for_a_real_difference() {
        let lead = |middle| Lead {
            middle,
            doubt: 0.05,
        };
        // The same lines, as they are heard better and better.
        assert_eq!(lead(0.2).step(None), 0.0);
        let step = lead(0.25).step(None);
        assert!((step - 0.15).abs() < 1e-9);
        for middle in [0.14, 0.2, 0.3, 0.38] {
            assert_eq!(lead(middle).step(Some(step)), step, "{}", middle);
        }
        assert!((lead(0.45).step(Some(step)) - 0.35).abs() < 1e-9);
        assert!((lead(-0.1).step(Some(step)) + 0.08).abs() < 1e-9);
        // A step that was wrong goes away, also when the lines are not far off with it.
        assert_eq!(lead(0.0).step(Some(-0.16)), 0.0);
    }

    #[test]
    fn a_few_lines_say_nothing_yet() {
        let (voices, cues) = film(900.0);
        let sound = hear(&voices, 0.0, 15.0);
        assert_eq!(Lead::of(&moved(&cues, -0.25), &sound), None);
    }

    #[test]
    fn two_minutes_are_enough() {
        let (voices, cues) = film(900.0);
        for from in [0.0, 200.0, 400.0, 700.0] {
            let sound = hear(&voices, from, from + 120.0);
            let lead = Lead::of(&moved(&cues, -0.25), &sound).unwrap();
            let step = lead.step(None);
            assert!((step - 0.15).abs() < 0.05, "{}: {}", from, step);
        }
    }

    #[test]
    fn a_line_at_the_edge_of_what_was_heard_says_nothing() {
        // Many places of a second and a half, and in each of them somebody begins to talk.
        let mut sound = Sound::default();
        let mut cues = Vec::new();
        for place in 1..=24 {
            let start = f64::from(place) * 30.0;
            let scores = (0..94).map(|index| if index < 20 { 0.1 } else { 0.9 });
            sound.add(&Voices {
                start,
                scores: scores.collect(),
            });
            cues.push(Cue::new(start - 0.2, start + 1.0));
        }
        assert_eq!(Lead::of(&cues, &sound), None);
    }

    #[test]
    fn a_beat_is_not_a_talk() {
        let (voices, cues) = film(900.0);
        // Something loud begins every 1.1 seconds, wherever the lines are.
        let beats = (0..voices.scores.len()).map(|index| {
            let is_loud = (index as f64 * HOP) % 1.1 < 0.6;
            if is_loud {
                0.9
            } else {
                0.1
            }
        });
        let music = Voices {
            start: 0.0,
            scores: beats.collect(),
        };
        let lead = Lead::of(&moved(&cues, -0.25), &hear(&music, 0.0, 900.0));
        assert_eq!(lead.map_or(0.0, |lead| lead.step(None)), 0.0);
    }
}
