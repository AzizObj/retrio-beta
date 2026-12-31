//! Finds how the times of a subtitle have to change to fit a video.

use super::Cue;
use serde::{Deserialize, Serialize};

/// From this time of the video on: time in the video = time in the subtitle * rate + offset. A line is shown in every
/// segment that brings it into its own part of the video. So the lines of a scene that is there twice are there twice,
/// and those of a scene that this version of the film does not have are not in the way of others.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Segment {
    pub from: f64,
    pub rate: f64,
    pub offset: f64,
}

/// The subtitle as it is.
pub const UNCHANGED: Segment = Segment {
    from: 0.0,
    rate: 1.0,
    offset: 0.0,
};

impl Segment {
    pub fn apply(&self, time: f64) -> f64 {
        time * self.rate + self.offset
    }
}

/// The times in the video at which a line that starts at this time of the subtitle is shown.
pub fn shown(segments: &[Segment], start: f64) -> impl Iterator<Item = f64> + '_ {
    segments
        .iter()
        .enumerate()
        .filter_map(move |(index, segment)| {
            let at = segment.apply(start);
            // Nothing comes before the first one.
            let is_after = index == 0 || at >= segment.from;
            let is_before = segments.get(index + 1).is_none_or(|next| at < next.from);
            (is_after && is_before).then_some(at)
        })
}

/// A step that is smaller than this leaves every line there, also one that is between two parts of the timing.
const SCENE_LOST: f64 = 3.0;
/// A scene that is there twice moves the lines after it at least this far.
const SCENE_TWICE: f64 = 10.0;

/// The times at which the app shows a line. Around a step it is less strict than the timing itself: a line is not lost
/// there, and not shown twice. The same rules are in subtitlesTiming.js.
pub fn on_screen(segments: &[Segment], start: f64) -> Vec<f64> {
    let mut times: Vec<f64> = shown(segments, start).collect();
    if times.is_empty() {
        let between = segments.windows(2).find_map(|two| {
            let (before, after) = (two[0].apply(start), two[1].apply(start));
            let border = two[1].from;
            let is_here = before >= border && after < border;
            is_here.then_some((before, after, border))
        });
        let (before, after, border) = match between {
            Some(between) if between.0 - between.1 < SCENE_LOST => between,
            _ => return times,
        };
        times.push(if before - border <= border - after {
            before
        } else {
            after
        });
    }
    let mut before: Option<f64> = None;
    times.retain(|time| {
        let last = before.replace(*time);
        last.is_none_or(|last| (time - last).abs() >= SCENE_TWICE)
    });
    times
}

#[derive(Debug, Clone, PartialEq)]
pub struct Fit {
    pub segments: Vec<Segment>,
    /// The share of the lines that start together with something in the reference.
    pub share: f64,
    /// How far that is from luck, in standard deviations.
    pub certainty: f64,
}

/// Another film never gets more than half of this.
pub const CERTAIN: f64 = 10.0;

impl Fit {
    pub fn is_good(&self) -> bool {
        // Every change of the offset is one more chance to fit by luck.
        let changes = self.segments.len().saturating_sub(1);
        self.share >= 0.28 && self.certainty >= CERTAIN + changes as f64
    }
}

const FILM: f64 = 24_000.0 / 1001.0;
/// A film is often sped up or slowed down when its frame rate changes.
pub const RATES: [f64; 7] = [
    1.0,
    24.0 / FILM,
    FILM / 24.0,
    25.0 / FILM,
    FILM / 25.0,
    25.0 / 24.0,
    24.0 / 25.0,
];

const MAX_OFFSET: f64 = 900.0;
const BIN: f64 = 0.1;
/// How far a line can be from its reference and still belong to it.
const NEAR: f64 = 0.35;
/// Two subtitles divide the same talk into other lines, but both have a line within so many seconds. With more, one that
/// has only every tenth line looks whole. Lines that never end count only for so long.
const COVERED: f64 = 4.0;
const LONGEST_LINE: f64 = 10.0;
const GROUP: usize = 30;
/// Two people place the same line this exactly, in seconds.
const EXACT: f64 = 0.1;
/// So many lines start and end somewhere else, because the talk was divided in another way.
const ODD: f64 = 0.25;
const ODD_END: f64 = 0.5;
/// A line that ends less than this before the next one starts ends because of it, so its end says nothing more, in seconds.
const FOLLOWS: f64 = 0.25;
/// How crowded the reference is, is counted in parts of so many seconds.
const CROWD: f64 = 10.0;
/// Lines next to each other are not as different as they look, so each one counts only for this much.
const COUNTS: f64 = 0.6;
/// What a change of the offset costs, and how much more a big one does, as natural logarithms.
const SWITCH: f64 = 6.0;
const FAR_SWITCH: f64 = 4.0;
/// The plain speed wins unless another one is so much likelier, as a natural logarithm.
const OTHER_SPEED: f64 = 12.0;
const ENOUGH: usize = 12;

/// The subtitle in pieces that each have their own offset. `reference` has the right times.
pub fn to_cues(subtitle: &[Cue], reference: &[Cue]) -> Option<Fit> {
    let fit = at_usual_speed(subtitle, reference)?;
    if fit.is_good() {
        return Some(fit);
    }
    // Rare, but some subtitles were made for a copy with a speed of its own.
    let reference = Reference::new(reference);
    let rates: Vec<f64> = (-25..=25)
        .map(|step| 1.0 + f64::from(step) * 0.002)
        .collect();
    let other = self::fit(subtitle, &reference, &rates);
    Some(if other.is_good() { other } else { fit })
}

/// The same without the search for a speed that no film has, which takes much longer.
pub fn at_usual_speed(subtitle: &[Cue], reference: &[Cue]) -> Option<Fit> {
    let is_enough = subtitle.len() >= ENOUGH && reference.len() >= ENOUGH;
    is_enough.then(|| fit(subtitle, &Reference::new(reference), &RATES))
}

fn fit(subtitle: &[Cue], reference: &Reference, rates: &[f64]) -> Fit {
    let mut best = follow(subtitle, reference, 1.0);
    for rate in rates.iter().filter(|rate| **rate != 1.0) {
        let other = follow(subtitle, reference, *rate);
        if other.0
            > best.0
                + if best.1[0].1.rate == 1.0 {
                    OTHER_SPEED
                } else {
                    0.0
                }
        {
            best = other;
        }
    }
    // A speed that is not in the list looks like a stair of small changes.
    // Every round gets closer to the real one.
    for _ in 0..4 {
        if best.1.len() <= 3 {
            break;
        }
        let other = slope(subtitle, reference, &best.1)
            .map(|rate| follow(subtitle, reference, rate))
            .filter(|other| other.0 > best.0);
        match other {
            Some(other) => best = other,
            None => break,
        }
    }
    let parts = refine(subtitle, reference, best.1);
    let (share, certainty) = measure(subtitle, reference, &parts);
    Fit {
        segments: in_video(subtitle, &parts),
        share,
        certainty,
    }
}

/// The parts as parts of the video: every one starts with its first line, right after the last one before it.
fn in_video(subtitle: &[Cue], parts: &[(usize, Segment)]) -> Vec<Segment> {
    const MOMENT: f64 = 0.05;
    let mut segments: Vec<Segment> = Vec::with_capacity(parts.len());
    for (first, segment) in parts {
        let from = segments.last().map_or(0.0, |before| {
            let start = segment.apply(subtitle[*first].start) - MOMENT;
            let end = before.apply(subtitle[first - 1].start) + MOMENT;
            start.max(end).max(before.from)
        });
        segments.push(Segment { from, ..*segment });
    }
    segments
}

/// The cues with the times of the video.
pub fn moved(cues: &[Cue], segments: &[Segment]) -> Vec<Cue> {
    let mut result: Vec<Cue> = cues
        .iter()
        .flat_map(|cue| {
            shown(segments, cue.start).map(move |start| Cue {
                start,
                end: start + cue.end - cue.start,
                length: cue.length,
            })
        })
        .collect();
    result.sort_by(|a, b| a.start.total_cmp(&b.start));
    result
}

/// How much of what is said in the reference the subtitle has too. One with half of the film has half of it.
pub fn cover(cues: &[Cue], reference: &[Cue]) -> f64 {
    // The latest end of all lines until each one, because a line can go on while others come and go.
    let ends = cues.iter().scan(f64::MIN, |latest, cue| {
        *latest = latest.max(cue.end.min(cue.start + LONGEST_LINE));
        Some(*latest)
    });
    let ends: Vec<f64> = ends.collect();
    let is_covered = |line: &&Cue| {
        let next = cues.partition_point(|cue| cue.start <= line.start + COVERED);
        next > 0 && ends[next - 1] >= line.start - COVERED
    };
    let covered = reference.iter().filter(is_covered).count();
    covered as f64 / reference.len().max(1) as f64
}

/// The times at which lines start, or at which they end.
struct Times {
    times: Vec<f64>,
    /// How many there are in a second, in every part of the video and in all of it.
    crowds: Vec<f64>,
    usual: f64,
}

impl Times {
    fn new(times: Vec<f64>) -> Self {
        let last = times.last().map_or(0.0, |last| last.max(0.0));
        let usual = times.len().max(1) as f64 / last.max(CROWD);
        let mut counts = vec![0.0; (last / CROWD) as usize + 1];
        for time in times.iter().filter(|time| **time >= 0.0) {
            counts[(time / CROWD) as usize] += 1.0;
        }
        let crowd = |at: usize| {
            let near = &counts[at.saturating_sub(1)..(at + 2).min(counts.len())];
            // One more part that is like all of them, so an empty one is only a thin one.
            (near.iter().sum::<f64>() + usual * CROWD) / ((near.len() + 1) as f64 * CROWD)
        };
        Self {
            crowds: (0..counts.len()).map(crowd).collect(),
            usual,
            times,
        }
    }

    /// How much likelier the closest time is when something belongs to it than when it is there by luck, as a natural
    /// logarithm. `odd` is how often it belongs to nothing. Some files do not tell when a line ends, and that says nothing.
    fn says(&self, time: f64, odd: f64) -> f64 {
        if self.times.is_empty() {
            return 0.0;
        }
        let part = (time.max(0.0) / CROWD) as usize;
        let crowd = self.crowds.get(part).copied().unwrap_or(self.usual);
        let gap = Reference::gap(&self.times, time).abs() / EXACT;
        let exactly = (-0.5 * gap * gap).exp() * 2.0 / (EXACT * std::f64::consts::TAU.sqrt());
        // It can also be further away, with another one before it.
        let behind = (-0.778 * gap - 0.38 * gap * gap).exp();
        ((1.0 - odd) * (exactly / (2.0 * crowd) + behind) + odd).ln()
    }
}

struct Reference {
    starts: Times,
    ends: Times,
}

impl Reference {
    fn new(cues: &[Cue]) -> Self {
        let mut ends: Vec<f64> = cues
            .iter()
            .filter(|cue| cue.end > cue.start)
            .map(|cue| cue.end)
            .collect();
        ends.sort_by(f64::total_cmp);
        Self {
            starts: Times::new(cues.iter().map(|cue| cue.start).collect()),
            ends: Times::new(ends),
        }
    }

    /// How far the closest start is. Positive when it comes later.
    fn gap(times: &[f64], time: f64) -> f64 {
        let next = times.partition_point(|other| *other < time);
        let after = times.get(next).map_or(f64::INFINITY, |other| other - time);
        let before = next
            .checked_sub(1)
            .map_or(f64::INFINITY, |index| time - times[index]);
        if after < before {
            after
        } else {
            -before
        }
    }
    /// How much a line says for its place. Without an end only its start counts.
    fn score(&self, start: f64, end: Option<f64>) -> f64 {
        let ends = end.map_or(0.0, |end| 0.5 * self.ends.says(end, ODD_END));
        COUNTS * (self.starts.says(start, ODD) + ends)
    }
}

/// The best path through the possible offsets at one speed, and its score.
fn follow(subtitle: &[Cue], reference: &Reference, rate: f64) -> (f64, Vec<(usize, Segment)>) {
    let offsets = candidates(subtitle, reference, rate);
    if offsets.is_empty() {
        return (
            0.0,
            vec![(
                0,
                Segment {
                    from: 0.0,
                    rate,
                    offset: 0.0,
                },
            )],
        );
    }
    let mut totals = vec![0.0; offsets.len()];
    let mut history: Vec<Vec<u16>> = Vec::with_capacity(subtitle.len());
    let costs: Vec<Vec<f64>> = offsets
        .iter()
        .map(|to| {
            let cost = |from: &f64| SWITCH + FAR_SWITCH * (1.0 + (to - from).abs() / 2.0).ln();
            offsets.iter().map(cost).collect()
        })
        .collect();
    let mut before = totals.clone();
    let next = subtitle.iter().skip(1).map(|cue| cue.start);
    for (cue, next) in subtitle.iter().zip(next.chain([f64::MAX])) {
        let end = (next - cue.end >= FOLLOWS).then_some(cue.end * rate);
        before.copy_from_slice(&totals);
        let top = peak(&before).1;
        let mut from = Vec::with_capacity(offsets.len());
        for (index, offset) in offsets.iter().enumerate() {
            let mut source = index;
            if top - SWITCH > before[index] {
                for (other, total) in before.iter().enumerate() {
                    if other != index && total - costs[index][other] > totals[index] {
                        totals[index] = total - costs[index][other];
                        source = other;
                    }
                }
            }
            from.push(source as u16);
            totals[index] +=
                reference.score(cue.start * rate + offset, end.map(|end| end + offset));
        }
        history.push(from);
    }
    let (mut state, score) = peak(&totals);
    let mut changes = Vec::new();
    for index in (0..subtitle.len()).rev() {
        let before = history[index][state] as usize;
        if before != state || index == 0 {
            let segment = Segment {
                from: subtitle[index].start,
                rate,
                offset: offsets[state],
            };
            changes.push((index, segment));
        }
        state = before;
    }
    changes.reverse();
    changes.dedup_by_key(|change| change.0);
    (score, changes)
}

fn peak(values: &[f64]) -> (usize, f64) {
    values
        .iter()
        .copied()
        .enumerate()
        .fold((0, f64::NEG_INFINITY), |best, value| {
            if value.1 > best.1 {
                value
            } else {
                best
            }
        })
}

/// So many lines at the start and at the end are looked at alone, and so many of them have to agree.
const EDGES: [usize; 2] = [10, 18];
const EDGE_SHARE: f32 = 0.6;

/// Offsets that fit some part of the subtitle.
fn candidates(subtitle: &[Cue], reference: &Reference, rate: f64) -> Vec<f64> {
    let bins = (2.0 * MAX_OFFSET / BIN) as usize + 3;
    let mut whole = vec![0f32; bins];
    let mut found: Vec<f64> = Vec::new();
    let step = GROUP / 2;
    let mut groups: Vec<Vec<f32>> = Vec::new();
    let count = |part: &[Cue]| {
        let mut counts = vec![0f32; bins];
        for cue in part {
            let start = cue.start * rate;
            let first = reference
                .starts
                .times
                .partition_point(|other| *other < start - MAX_OFFSET);
            for other in &reference.starts.times[first..] {
                let position = (other - start + MAX_OFFSET) / BIN;
                if position >= (bins - 2) as f64 {
                    break;
                }
                let bin = position as usize;
                let share = (position - bin as f64) as f32;
                counts[bin] += 1.0 - share;
                counts[bin + 1] += share;
            }
        }
        counts
    };
    for part in subtitle.chunks(step) {
        let counts = count(part);
        for (total, count) in whole.iter_mut().zip(&counts) {
            *total += count;
        }
        groups.push(counts);
    }
    let smooth =
        |counts: &[f32], at: usize| counts[at - 1] * 0.7 + counts[at] + counts[at + 1] * 0.7;
    let mut add = |counts: &dyn Fn(usize) -> f32, most: usize, least: f32| {
        let mut top: Vec<(f32, usize)> = (1..bins - 1)
            .map(|at| (counts(at), at))
            .filter(|value| value.0 >= least)
            .collect();
        top.sort_by(|a, b| b.0.total_cmp(&a.0));
        let mut taken: Vec<usize> = Vec::new();
        for (_, at) in top {
            if taken.len() == most {
                break;
            }
            if taken.iter().all(|other| other.abs_diff(at) > 3) {
                taken.push(at);
                let offset = at as f64 * BIN - MAX_OFFSET;
                if found.iter().all(|other| (other - offset).abs() > 0.15) {
                    found.push(offset);
                }
            }
        }
    };
    add(&|at| smooth(&whole, at), 4, 6.0);
    for pair in groups.windows(2) {
        add(
            &|at| smooth(&pair[0], at) + smooth(&pair[1], at),
            2,
            GROUP as f32 * 0.3,
        );
    }
    // A short scene before the titles or after the credits has few lines, and often a time of its own.
    for edge in EDGES {
        let edge = edge.min(subtitle.len());
        for part in [&subtitle[..edge], &subtitle[subtitle.len() - edge..]] {
            let counts = count(part);
            add(&|at| smooth(&counts, at), 2, edge as f32 * EDGE_SHARE);
        }
    }
    found
}

/// Pairs of a line and the reference that it belongs to, as (time in the subtitle, error).
fn pairs(subtitle: &[Cue], reference: &Reference, segment: &Segment, near: f64) -> Vec<(f64, f64)> {
    subtitle
        .iter()
        .map(|cue| {
            let gap = Reference::gap(&reference.starts.times, segment.apply(cue.start));
            (cue.start, gap)
        })
        .filter(|pair| pair.1.abs() <= near)
        .collect()
}

fn median(mut values: Vec<f64>) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    values.sort_by(f64::total_cmp);
    Some(values[values.len() / 2])
}

fn line(points: &[(f64, f64)]) -> Option<(f64, f64)> {
    let count = points.len() as f64;
    let (x, y) = points
        .iter()
        .fold((0.0, 0.0), |sum, point| (sum.0 + point.0, sum.1 + point.1));
    let (x, y) = (x / count, y / count);
    let (top, bottom) = points.iter().fold((0.0, 0.0), |sum, point| {
        let dx = point.0 - x;
        (sum.0 + dx * (point.1 - y), sum.1 + dx * dx)
    });
    (bottom > 0.0).then(|| (top / bottom, y - top / bottom * x))
}

fn slope(subtitle: &[Cue], reference: &Reference, parts: &[(usize, Segment)]) -> Option<f64> {
    let mut points = Vec::new();
    for (index, (from, segment)) in parts.iter().enumerate() {
        let to = parts.get(index + 1).map_or(subtitle.len(), |part| part.0);
        for (time, gap) in pairs(&subtitle[*from..to], reference, segment, NEAR) {
            points.push((time, segment.apply(time) + gap));
        }
    }
    if points.len() < ENOUGH {
        return None;
    }
    let (rate, _) = line(&points)?;
    (0.9..1.1).contains(&rate).then_some(rate)
}

fn refine(
    subtitle: &[Cue],
    reference: &Reference,
    parts: Vec<(usize, Segment)>,
) -> Vec<(usize, Segment)> {
    let ends: Vec<usize> = parts
        .iter()
        .skip(1)
        .map(|part| part.0)
        .chain([subtitle.len()])
        .collect();
    parts
        .into_iter()
        .zip(ends)
        .map(|((from, mut segment), to)| {
            let lines = &subtitle[from..to];
            for near in [NEAR, 0.25, 0.2] {
                let gaps = pairs(lines, reference, &segment, near);
                segment.offset += median(gaps.iter().map(|pair| pair.1).collect()).unwrap_or(0.0);
            }
            // Over a long time even a tiny difference in speed can be heard.
            let points = pairs(lines, reference, &segment, 0.3);
            let span = lines[lines.len() - 1].start - lines[0].start;
            if points.len() >= 40 && span >= 900.0 {
                if let Some((tilt, shift)) = line(&points) {
                    if (tilt * span).abs() > 0.08 {
                        segment.rate += tilt;
                        segment.offset += shift;
                    }
                }
            }
            (from, segment)
        })
        .collect()
}

/// The share of the lines that hit something, and how far that is from luck.
fn measure(subtitle: &[Cue], reference: &Reference, parts: &[(usize, Segment)]) -> (f64, f64) {
    let (first, last) = (
        reference.starts.times[0] - NEAR,
        reference.starts.times[reference.starts.times.len() - 1] + NEAR,
    );
    // The share of lines that hit something when everything is moved by `extra`.
    let hits = |extra: f64| {
        let (mut all, mut hit) = (0.0, 0.0);
        for (index, (from, segment)) in parts.iter().enumerate() {
            let to = parts.get(index + 1).map_or(subtitle.len(), |part| part.0);
            for cue in &subtitle[*from..to] {
                let time = segment.apply(cue.start);
                if (first..=last).contains(&time) {
                    all += 1.0;
                    if Reference::gap(&reference.starts.times, time + extra).abs() <= 0.25 {
                        hit += 1.0;
                    }
                }
            }
        }
        (hit / f64::max(all, 1.0), all)
    };
    let (share, count) = hits(0.0);
    let others = [-23.7, -14.3, -7.9, 6.1, 11.7, 19.3, 31.1];
    let luck = others.iter().map(|extra| hits(*extra).0).sum::<f64>() / others.len() as f64;
    let luck = luck.clamp(0.02, 0.98);
    let certainty = (share - luck) / (luck * (1.0 - luck) / f64::max(count, 1.0)).sqrt();
    (share, certainty)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn segment(from: f64, offset: f64) -> Segment {
        Segment {
            from,
            rate: 1.0,
            offset,
        }
    }

    #[test]
    fn shows_a_line_in_every_part_it_belongs_to() {
        // The film starts with a scene from its sixth minute.
        let segments = [segment(0.0, -350.0), segment(60.0, 40.0)];
        let at = |start: f64| shown(&segments, start).collect::<Vec<_>>();
        assert_eq!(at(380.0), [30.0, 420.0]);
        assert_eq!(at(100.0), [-250.0, 140.0]);
        assert_eq!(at(10.0), [-340.0]);
        // This version leaves out what the subtitle has from 60 to 150.
        let segments = [segment(0.0, 0.0), segment(60.0, -90.0)];
        let at = |start: f64| shown(&segments, start).collect::<Vec<_>>();
        assert_eq!(at(59.0), [59.0]);
        assert_eq!(at(100.0), [] as [f64; 0]);
        assert_eq!(at(151.0), [61.0]);
    }

    #[test]
    fn knows_how_much_of_the_talk_a_subtitle_has() {
        let talk = |every: usize| -> Vec<Cue> {
            let starts = (0..700).step_by(every).map(|line| f64::from(line) * 5.0);
            starts.map(|start| Cue::new(start, start + 2.0)).collect()
        };
        let whole = talk(1);
        assert_eq!(cover(&whole, &whole), 1.0);
        // Two lines put together are still all of the talk.
        assert_eq!(cover(&talk(2), &whole), 1.0);
        // Only what is said in another language, or half of the film.
        assert!(cover(&talk(10), &whole) < 0.35);
        assert!((cover(&whole[..350], &whole) - 0.5).abs() < 0.01);
        // One broken line that stays on screen for the whole film.
        assert!(cover(&[Cue::new(0.0, 3600.0)], &whole) < 0.01);
        assert_eq!(cover(&[], &whole), 0.0);
        assert_eq!(cover(&whole, &[]), 0.0);
    }

    #[test]
    fn finds_a_short_scene_after_the_credits() {
        let mut seed = 7u32;
        let mut random = || {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            f64::from(seed >> 16) / 65536.0
        };
        let mut time = 4.0;
        let mut film = Vec::new();
        while time < 1200.0 {
            let length = 1.0 + 2.0 * random();
            film.push(Cue::new(time, time + length));
            time += length + 0.2 + 4.0 * random();
        }
        // The titles are ten seconds shorter in the version that the subtitle was made for.
        let last = film.len() - 9;
        for cue in &mut film[last..] {
            (cue.start, cue.end) = (cue.start + 30.0, cue.end + 30.0);
        }
        let mut subtitle = film.clone();
        for (index, cue) in subtitle.iter_mut().enumerate() {
            let later = if index < last { 2.0 } else { 12.4 };
            // Nobody places a line exactly like somebody else.
            let near = 0.16 * random() - 0.08;
            (cue.start, cue.end) = (cue.start + later + near, cue.end + later + near);
        }
        let fit = to_cues(&subtitle, &film).unwrap();
        assert!(fit.is_good());
        for (cue, line) in film.iter().zip(&subtitle) {
            let shown = shown(&fit.segments, line.start).next().unwrap();
            assert!((shown - cue.start).abs() < 0.25, "{} {shown}", cue.start);
        }
    }

    #[test]
    fn a_file_that_does_not_tell_when_its_lines_end_still_gives_their_times() {
        let film: Vec<Cue> = (0..200)
            .map(|index| 4.0 * f64::from(index) + f64::from(index * 7 % 5) * 0.6)
            .map(|start| Cue::new(start, start + 1.5))
            .collect();
        let later = |cue: &Cue| Cue::new(cue.start + 3.0, cue.end + 3.0);
        let subtitle: Vec<Cue> = film.iter().map(later).collect();
        // None of its lines has an end, or only every second one.
        for every in [1, 2] {
            let mut inside = film.clone();
            for cue in inside.iter_mut().step_by(every) {
                cue.end = cue.start;
            }
            let fit = to_cues(&subtitle, &inside).unwrap();
            assert!(fit.is_good());
            assert_eq!(fit.segments.len(), 1);
            assert!((fit.segments[0].offset + 3.0).abs() < 0.02);
        }
    }

    #[test]
    fn a_line_never_says_something_that_is_no_number() {
        let reference = Reference::new(&[Cue::new(5.0, 7.0), Cue::new(400.0, 400.0)]);
        for time in [-900.0, 0.0, 5.0, 200.0, 1e5] {
            assert!(reference.score(time, Some(time + 2.0)).is_finite());
            assert!(reference.score(time, None).is_finite());
        }
        // The closer the better.
        let says = |time: f64| reference.score(time, None);
        assert!(says(5.0) > says(5.1) && says(5.1) > says(5.3) && says(5.3) > says(6.0));
    }

    #[test]
    fn parts_start_with_their_first_line() {
        let cues: Vec<Cue> = (0..10)
            .map(|index| Cue::new(f64::from(index) * 10.0, f64::from(index) * 10.0 + 2.0))
            .collect();
        let parts = [(0, segment(0.0, 1.0)), (4, segment(0.0, 20.0))];
        let from: Vec<f64> = in_video(&cues, &parts).iter().map(|one| one.from).collect();
        assert_eq!(from, [0.0, 59.95]);
        // The lines after the change would be before the ones that are shown already.
        let parts = [(0, segment(0.0, 1.0)), (4, segment(0.0, -25.0))];
        let from: Vec<f64> = in_video(&cues, &parts).iter().map(|one| one.from).collect();
        assert_eq!(from, [0.0, 31.05]);
    }
}
