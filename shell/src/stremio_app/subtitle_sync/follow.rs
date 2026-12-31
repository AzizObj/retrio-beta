//! The small steps inside a part of a subtitle. Many subtitles are put together from those of several releases, or are a
//! little slower than the video. One offset is then right for a long part as a whole, and still a quarter of a second early
//! in one half of it and late in the other. So the offset of every piece is followed too, close to the one of its part.

use super::{Borders, Sound, HOP};
use std::{collections::BTreeSet, ops::RangeInclusive};

/// So many moments to each side of the one offset are looked at: half a second.
const ASIDE: i32 = 31;
/// From one piece to the next the offset goes one moment up this often, and one down as often, because the subtitle can
/// be a little slower than the video. It goes anywhere else this often, because another release can begin there.
const DRIFTS: f64 = 0.2;
const JUMPS: f64 = 0.08;
/// Over so many missing pieces it has gone as far as it can.
const FORGOTTEN: u32 = 20;
/// Lines next to each other are not as different as they look, so what a piece says counts only for this much. And this
/// many pieces say something about another talk.
const COUNTS: f64 = 0.8;
const ODD: f64 = 0.05;
/// A piece that is unsure of its offset by this much, in seconds, counts half.
const UNSURE: f64 = 0.05;
/// The lines move once more only when that brings the pieces closer by this much, in squares of seconds. Less than that
/// nobody sees, and the lines would never rest.
const WORTH: f64 = 0.015;

/// Where one piece wants the lines, in seconds, and how much that counts, up to 1.
struct Wish {
    number: u32,
    offset: f64,
    counts: f64,
}

/// The small steps inside a part that has one offset, in moments: the first piece of each and its offset, in seconds. Only
/// the pieces that are `clear` say something about them: music can sound like talk that is a little early.
pub fn follow(
    sound: &Sound,
    lines: &[Borders],
    (numbers, clear): (RangeInclusive<u32>, &BTreeSet<u32>),
    offset: i32,
) -> Vec<(u32, f64)> {
    let start = *numbers.start();
    let pieces: Vec<u32> = clear.range(numbers).copied().collect();
    let mut steps = fewest_steps(&wishes(sound, lines, &pieces, offset));
    match steps.first_mut() {
        Some(first) => first.0 = start,
        None => steps.push((start, f64::from(offset) * HOP)),
    }
    steps
}

/// What every piece wants, with what the ones before and after it say about it.
fn wishes(sound: &Sound, lines: &[Borders], numbers: &[u32], offset: i32) -> Vec<Wish> {
    let near: Vec<i32> = (offset - ASIDE..=offset + ASIDE).collect();
    let pieces = numbers.iter().filter_map(|number| {
        let says = sound.0.get(number)?.says(*number, lines, &near);
        let most = says.iter().copied().fold(f32::MIN, f32::max);
        let chances = says
            .iter()
            .map(|says| (f64::from(says - most) * COUNTS).exp())
            .collect();
        let chances = whole(chances);
        let usual = ODD / near.len() as f64;
        let chances = chances.iter().map(|chance| chance * (1.0 - ODD) + usual);
        Some((*number, chances.collect()))
    });
    let pieces: Vec<(u32, Vec<f64>)> = pieces.collect();
    let both =
        |one: &[f64], other: &[f64]| whole(one.iter().zip(other).map(|(a, b)| a * b).collect());

    // From the first piece to each one, and from the last one back.
    let mut until: Vec<Vec<f64>> = Vec::with_capacity(pieces.len());
    for (index, (number, says)) in pieces.iter().enumerate() {
        let before = match index.checked_sub(1) {
            Some(before) => onward(&until[before], number - pieces[before].0),
            None => whole(vec![1.0; near.len()]),
        };
        until.push(both(&before, says));
    }
    let mut after = whole(vec![1.0; near.len()]);
    let mut wishes = Vec::with_capacity(pieces.len());
    for (index, (number, says)) in pieces.iter().enumerate().rev() {
        let chances = both(&until[index], &after);
        let seconds = near.iter().map(|offset| f64::from(*offset) * HOP);
        let places: Vec<(f64, &f64)> = seconds.zip(&chances).collect();
        let offset: f64 = places.iter().map(|(at, chance)| at * *chance).sum();
        let spread: f64 = places
            .iter()
            .map(|(at, chance)| (at - offset).powi(2) * *chance)
            .sum();
        wishes.push(Wish {
            number: *number,
            offset,
            counts: 1.0 / (1.0 + spread / UNSURE.powi(2)),
        });
        if let Some(before) = index.checked_sub(1) {
            after = onward(&both(&after, says), number - pieces[before].0);
        }
    }
    wishes.reverse();
    wishes
}

/// The chances with a sum of 1.
fn whole(mut chances: Vec<f64>) -> Vec<f64> {
    let all: f64 = chances.iter().sum();
    chances.iter_mut().for_each(|chance| *chance /= all);
    chances
}

/// The chances so many pieces later.
fn onward(chances: &[f64], pieces: u32) -> Vec<f64> {
    let mut chances = chances.to_vec();
    let last = chances.len() - 1;
    let anywhere = JUMPS / chances.len() as f64;
    for _ in 0..pieces.min(FORGOTTEN) {
        let next = (0..=last).map(|at| {
            let beside = chances[at.saturating_sub(1)] + chances[(at + 1).min(last)];
            let stays = chances[at] * (1.0 - 2.0 * DRIFTS) + beside * DRIFTS;
            stays * (1.0 - JUMPS) + anywhere
        });
        chances = next.collect();
    }
    chances
}

/// The fewest steps that stay close to what all pieces want: the first piece of each and its offset.
fn fewest_steps(wishes: &[Wish]) -> Vec<(u32, f64)> {
    // The sums up to every piece, so any part of them is one subtraction.
    let mut sums = vec![[0.0; 3]];
    for wish in wishes {
        let [counts, once, twice] = sums[sums.len() - 1];
        let (weight, offset) = (wish.counts, wish.offset);
        sums.push([
            counts + weight,
            once + weight * offset,
            twice + weight * offset * offset,
        ]);
    }
    let middle = |from: usize, to: usize| {
        let [counts, once, _] = std::array::from_fn(|at| sums[to][at] - sums[from][at]);
        once / counts
    };
    // How far from their wishes the pieces up to each one are at best, and where the last step before it begins.
    let mut best = vec![(0.0, 0)];
    for to in 1..=wishes.len() {
        let steps = (0..to).map(|from| {
            let [counts, once, twice] = std::array::from_fn(|at| sums[to][at] - sums[from][at]);
            let (before, _): (f64, usize) = best[from];
            (before + (twice - once * once / counts) + WORTH, from)
        });
        best.extend(steps.min_by(|a, b| a.0.total_cmp(&b.0)));
    }
    let mut steps = Vec::new();
    let mut to = wishes.len();
    while to > 0 {
        let from = best[to].1;
        steps.push((wishes[from].number, middle(from, to)));
        to = from;
    }
    steps.reverse();
    steps
}
