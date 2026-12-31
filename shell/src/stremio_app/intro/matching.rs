//! Finds the longest sound that two episodes share.

use super::print::{steps, UNKNOWN};
use std::ops::Range;

/// The same sound differs in fewer bits of 32 than this, and other sound in about 16.
const LIMIT: i32 = 11;
/// Shorter than this is a logo or a jingle between two scenes.
pub const SHORTEST: f64 = 10.0;
/// Longer than this is the same episode again.
pub const LONGEST: f64 = 200.0;
/// What was not heard says nothing. Behind a longer hole the sound could be anything.
const LONGEST_HOLE: f64 = 3.0;

/// Behind so many steps of other sound the same sound is over, however long it was before.
const LONGEST_OTHER: f64 = 5.0;
/// By how much other sound is worse than `LIMIT` for each step.
const OTHER: i32 = 16 - LIMIT;

#[derive(Debug, Clone, PartialEq)]
pub struct Match {
    /// Where the sound is in the first and in the second print.
    pub first: Range<usize>,
    pub second: Range<usize>,
    pub score: i32,
}

impl Match {
    fn overlaps(&self, other: &Self) -> bool {
        self.first.start < other.first.end && other.first.start < self.first.end
    }
}

/// The longest sound that both have.
pub fn longest(first: &[u32], second: &[u32]) -> Option<Match> {
    let found = shared(first, second).into_iter().next();
    // The same episode again says nothing about its parts.
    found.filter(|found| found.first.len() <= steps(LONGEST))
}

/// Every sound that both have, the best one first. No two of them overlap in the first print.
///
/// Every way to lay one print over the other is tried. In each one, a part is good when many steps agree and few
/// do not.
pub fn shared(first: &[u32], second: &[u32]) -> Vec<Match> {
    let ways = (0..first.len())
        .map(|start| (start, 0))
        .chain((1..second.len()).map(|start| (0, start)));
    let mut found = Vec::new();
    for (a, b) in ways {
        good_parts(&first[a..], &second[b..], |part, score| {
            let moved = |by: usize| part.start + by..part.end + by;
            found.push(Match {
                first: moved(a),
                second: moved(b),
                score,
            });
        });
    }
    found.sort_by_key(|found| std::cmp::Reverse(found.score));
    let mut kept: Vec<Match> = Vec::new();
    for found in found {
        if !kept.iter().any(|better| better.overlaps(&found)) {
            kept.push(found);
        }
    }
    kept
}

/// Whether `found` is so much at the same distance that the two are one file. A silence can cut it in pieces.
pub fn is_same_file(found: &[Match]) -> bool {
    let distance = |found: &Match| found.first.start as i64 - found.second.start as i64;
    found.iter().any(|one| {
        let same = found
            .iter()
            .filter(|other| (distance(other) - distance(one)).abs() <= 1);
        same.map(|other| other.first.len()).sum::<usize>() > steps(LONGEST)
    })
}

#[derive(Default, Clone)]
struct Best {
    score: i32,
    part: Range<usize>,
    /// How many of the steps were heard in both prints.
    heard: usize,
}

impl Best {
    fn is_good(&self) -> bool {
        self.heard >= steps(SHORTEST) && self.score >= steps(SHORTEST) as i32 * 2
    }
}

fn good_parts(first: &[u32], second: &[u32], mut found: impl FnMut(Range<usize>, i32)) {
    let longest_hole = steps(LONGEST_HOLE);
    let longest_other = steps(LONGEST_OTHER) as i32 * OTHER;
    let mut best = Best::default();
    let (mut score, mut start, mut heard, mut hole) = (0, 0, 0, 0);
    for (at, (a, b)) in first.iter().zip(second).enumerate() {
        if *a == UNKNOWN || *b == UNKNOWN {
            hole += 1;
        } else {
            hole = 0;
            heard += 1;
            score += LIMIT - (a ^ b).count_ones() as i32;
        }
        if score <= 0 || hole > longest_hole || best.score - score > longest_other {
            if best.is_good() {
                found(best.part.clone(), best.score);
            }
            best = Best::default();
            (score, heard, start) = (0, 0, at + 1);
        } else if score > best.score {
            best = Best {
                score,
                part: start..at + 1,
                heard,
            };
        }
    }
    if best.is_good() {
        found(best.part, best.score);
    }
}

#[cfg(test)]
mod tests {
    use super::{
        super::print::{print, seconds, tests::music},
        *,
    };

    fn episode(parts: &[(u64, f64)]) -> Vec<u32> {
        let sound: Vec<i16> = parts
            .iter()
            .flat_map(|(seed, length)| music(*seed, *length))
            .collect();
        print(&sound)
    }

    #[test]
    fn finds_the_theme_at_two_places() {
        let first = episode(&[(1, 40.0), (7, 30.0), (2, 30.0)]);
        let second = episode(&[(3, 12.0), (7, 30.0), (4, 50.0)]);
        let found = longest(&first, &second).unwrap();
        for (at, expected) in [
            (found.first.start, 40.0),
            (found.first.end, 70.0),
            (found.second.start, 12.0),
            (found.second.end, 42.0),
        ]
        .iter()
        {
            assert!((seconds(*at) - expected).abs() < 0.5, "{:?}", found);
        }
    }

    #[test]
    fn finds_nothing_in_different_episodes() {
        let first = episode(&[(1, 60.0)]);
        assert_eq!(longest(&first, &episode(&[(2, 60.0)])), None);
        assert_eq!(longest(&first, &[]), None);
        assert_eq!(longest(&[UNKNOWN; 2000], &[UNKNOWN; 2000]), None);
    }

    #[test]
    fn leaves_out_jingles_and_repeated_episodes() {
        let first = episode(&[(1, 20.0), (7, 6.0), (2, 20.0)]);
        let second = episode(&[(3, 30.0), (7, 6.0), (4, 20.0)]);
        assert_eq!(longest(&first, &second), None);
        let whole = episode(&[(5, 220.0)]);
        assert_eq!(longest(&whole, &whole), None);
    }

    #[test]
    fn a_scene_between_two_equal_sounds_is_not_part_of_them() {
        let whole = |scene| episode(&[(7, 20.0), (scene, 10.0), (8, 20.0)]);
        let found = shared(&whole(1), &whole(2));
        let lengths: Vec<_> = found.iter().map(|found| found.first.len()).collect();
        assert!(
            lengths.len() == 2 && lengths.iter().all(|length| *length < steps(22.0)),
            "{:?}",
            lengths
        );
    }

    #[test]
    fn does_not_go_on_behind_a_hole_that_nobody_heard() {
        let shared = episode(&[(7, 12.0)]);
        let hole = vec![UNKNOWN; steps(40.0)];
        let with_hole = [&shared[..steps(5.0)], &hole, &shared[steps(5.0)..]].concat();
        assert_eq!(longest(&with_hole, &with_hole), None);
        // A short silence inside the same music is part of it.
        let silent = vec![UNKNOWN; steps(2.0)];
        let with_silence = [&shared[..steps(5.0)], &silent, &shared[steps(5.0)..]].concat();
        let found = longest(&with_silence, &with_silence).unwrap();
        assert!(found.first.len() > steps(13.0), "{:?}", found);
    }
}
