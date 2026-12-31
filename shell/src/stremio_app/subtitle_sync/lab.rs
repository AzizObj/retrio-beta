//! Measures the sync with real films and the subtitles that people made for them. Nothing here is part of the app.
//!
//! `SYNC_LAB` is a folder with a folder for every film: `tracks.json` has its subtitles, `film.json` its address and
//! `voices.json` what was heard in it. `SYNC_TOOLS` is the folder of ffmpeg.

use super::{
    align::{self, Segment},
    audio, engine,
    talk::{Match, Sound, Voices},
    Cue, SubtitleSync,
};
use crate::stremio_app::ffmpeg;
use serde::Deserialize;
use std::{
    convert::TryFrom,
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

#[derive(Deserialize)]
struct Track {
    id: String,
    cues: Vec<Cue>,
}

#[derive(Deserialize)]
struct Film {
    url: String,
}

fn setting(name: &str) -> String {
    std::env::var(name).expect(name)
}

fn folder(film: &str) -> PathBuf {
    PathBuf::from(setting("SYNC_LAB")).join(film)
}

fn read<T: serde::de::DeserializeOwned>(film: &str, name: &str) -> T {
    serde_json::from_slice(&fs::read(folder(film).join(name)).unwrap()).unwrap()
}

/// `SYNC_EVERY` takes only some of the subtitles, so a measure is quick, and `SYNC_ONLY` the ones whose name starts with
/// a language.
fn some(tracks: Vec<Track>) -> Vec<Track> {
    let every = std::env::var("SYNC_EVERY").map_or(1, |every| every.parse().unwrap());
    let only = std::env::var("SYNC_ONLY").unwrap_or_default();
    let wanted = tracks
        .into_iter()
        .filter(|track| track.id.starts_with(&only));
    wanted.step_by(every).collect()
}

/// Runs `work` for every item, on many threads, and keeps the order.
fn spread<T: Sync, R: Send>(items: &[T], work: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let threads = std::env::var("SYNC_THREADS").map_or(4, |threads| threads.parse().unwrap());
    let next = AtomicUsize::new(0);
    let results: Vec<_> = items.iter().map(|_| Mutex::new(None)).collect();
    thread::scope(|scope| {
        for _ in 0..threads {
            scope.spawn(|| loop {
                let index = next.fetch_add(1, Ordering::Relaxed);
                let Some(item) = items.get(index) else { break };
                *results[index].lock().unwrap() = Some(work(item));
            });
        }
    });
    let taken = results.into_iter().map(|one| one.into_inner().unwrap());
    taken.map(Option::unwrap).collect()
}

/// Hears whole films and saves what was heard, so they are read only once.
#[test]
#[ignore]
fn hear() {
    let films = setting("SYNC_FILMS");
    let tools = ffmpeg::folder().unwrap();
    for film in films.split(',') {
        let address: Film = read(film, "film.json");
        let go_on = AtomicBool::new(false);
        let sound = audio::Audio::open(&tools, &address.url, 0, &go_on).unwrap();
        let samples = sound
            .samples(&tools, 0.0, 20_000.0, Duration::from_secs(900), &go_on)
            .unwrap();
        let heard = [(0.0, audio::hear(0.0, &samples).scores)];
        fs::write(
            folder(film).join("voices.json"),
            serde_json::to_vec(&heard).unwrap(),
        )
        .unwrap();
        println!("{film}: {} s", samples.len() / audio::RATE);
    }
}

/// How much the lines and the voices have in common, from -1 to 1.
fn agreement(cues: &[Cue], voices: &Voices) -> f64 {
    let mut lines = vec![0.0; voices.scores.len()];
    for cue in cues {
        let at = |time: f64| ((time.max(0.0) / audio::HOP) as usize).min(lines.len());
        let (from, to) = (at(cue.start), at(cue.end));
        lines[from..to].iter_mut().for_each(|line| *line = 1.0);
    }
    let count = lines.len() as f64;
    let mean = |of: &mut dyn Iterator<Item = f64>| of.sum::<f64>() / count;
    let score = |index: usize| f64::from(voices.scores[index]);
    let (a, b) = (
        mean(&mut lines.iter().copied()),
        mean(&mut (0..lines.len()).map(score)),
    );
    let shared = mean(&mut (0..lines.len()).map(|index| (lines[index] - a) * (score(index) - b)));
    let spread = mean(&mut (0..lines.len()).map(|index| (score(index) - b).powi(2)));
    shared / (a * (1.0 - a) * spread).sqrt()
}

/// What is known about a film: what was heard in it, and the subtitle that fits the voices best with the fewest changes.
struct Known {
    tracks: Vec<Track>,
    voices: Voices,
    reference: Vec<Cue>,
}

impl Known {
    fn read(film: &str) -> Self {
        let tracks: Vec<Track> = read(film, "tracks.json");
        let heard: Vec<(f64, Vec<f32>)> = read(film, "voices.json");
        let voices = Voices {
            start: 0.0,
            scores: heard[0].1.clone(),
        };
        // Kept in a file, so every change of the sync is measured against the same one.
        let saved = folder(film).join("reference.json");
        if let Ok(saved) = fs::read(&saved) {
            return Self {
                tracks: some(tracks),
                voices,
                reference: serde_json::from_slice(&saved).unwrap(),
            };
        }
        let mut whole = Sound::default();
        whole.add(&voices);
        let begun = Instant::now();
        let fitted = spread(&tracks, |track| {
            let timing = Match::new(&track.cues, engine::RANGE).fit(&whole)?;
            let cues = align::moved(&track.cues, &timing.segments);
            let changes = timing.segments.len() as i32 - 1;
            Some((agreement(&cues, &voices) * 0.95_f64.powi(changes), cues))
        });
        println!(
            "{film}: {:.2?} for {} whole subtitles",
            begun.elapsed(),
            tracks.len()
        );
        let best = fitted
            .into_iter()
            .flatten()
            .max_by(|a, b| a.0.total_cmp(&b.0));
        let (_, reference) = best.expect("no subtitle fits this film");
        let cues: Vec<_> = reference
            .iter()
            .map(|cue| serde_json::json!({ "start": cue.start, "end": cue.end, "length": cue.length }))
            .collect();
        fs::write(saved, serde_json::to_vec(&cues).unwrap()).unwrap();
        Self {
            tracks: some(tracks),
            voices,
            reference,
        }
    }

    fn part(&self, from: f64, to: f64) -> Voices {
        let at = |time: f64| ((time / audio::HOP) as usize).min(self.voices.scores.len());
        Voices {
            start: from,
            scores: self.voices.scores[at(from)..at(to)].to_vec(),
        }
    }

    /// The start of every line that the reference has too, and when it has to be on screen.
    fn lines(&self, track: &Track) -> Option<Vec<(f64, f64)>> {
        let right = align::to_cues(&track.cues, &self.reference).filter(|fit| fit.is_good())?;
        let starts = track.cues.iter().map(|cue| cue.start);
        let lines =
            starts.filter_map(|start| Some((start, align::shown(&right.segments, start).next()?)));
        let lines: Vec<(f64, f64)> = lines.collect();
        let is_known = |wanted: f64| {
            let near = self
                .reference
                .partition_point(|cue| cue.start < wanted - 0.25);
            let same = self.reference.get(near);
            same.is_some_and(|cue| cue.start < wanted + 0.25)
        };
        // A line can be close to one of the reference by luck, so most of the lines around it have to be too. That
        // leaves out the parts in which this comparison is wrong itself, because the subtitle was cut in another way.
        let known: Vec<bool> = lines.iter().map(|line| is_known(line.1)).collect();
        let is_sure = |index: &usize| {
            let around = &known[index.saturating_sub(4)..(index + 5).min(known.len())];
            known[*index] && around.iter().filter(|known| **known).count() * 3 >= around.len() * 2
        };
        Some(
            (0..lines.len())
                .filter(is_sure)
                .map(|index| lines[index])
                .collect(),
        )
    }
}

/// The times of the subtitle itself.
const UNCHANGED: [Segment; 1] = [Segment {
    from: 0.0,
    rate: 1.0,
    offset: 0.0,
}];

fn is_right(segments: &[Segment], (start, wanted): (f64, f64)) -> bool {
    align::shown(segments, start).any(|at| (at - wanted).abs() < 0.45)
}

/// Whole films as they are watched: the sound comes in ahead of the picture, and every line is shown with the timing
/// that was known at that moment.
#[test]
#[ignore]
fn watch() {
    const AHEAD: f64 = 90.0;
    const PART: f64 = 30.0;
    let films = setting("SYNC_FILMS");
    let mut total = [0.0; 4];
    for film in films.split(',') {
        let known = Known::read(film);
        let voices = &known.voices;
        let results = spread(&known.tracks, |track| {
            let lines = known.lines(track)?;
            let mut matching = Match::new(&track.cues, engine::RANGE);
            let mut sound = Sound::default();
            let (mut shown, mut good, mut first) = (UNCHANGED.to_vec(), 0, None);
            // Lines that somebody sees at a time that is not theirs.
            let (mut seen, mut strange) = (0, 0);
            let minutes = std::env::var("SYNC_MINUTES")
                .ok()
                .and_then(|m| m.parse::<usize>().ok())
                .unwrap_or(usize::MAX / 4);
            let whole = (voices.length() / PART) as usize;
            let count = whole.min(minutes * 2);
            // What is on screen until the last part is there.
            let until = if count == whole {
                f64::MAX
            } else {
                count as f64 * PART - AHEAD
            };
            for part in 0..count {
                let from = part as f64 * PART;
                sound.add(&known.part(from, from + PART));
                let screen = (from + PART - AHEAD).max(0.0);
                let timing = matching.fit(&sound)?;
                if timing.is_clear(screen) {
                    first = first.or(Some((
                        from + PART,
                        timing.segments.last().map_or(0.0, |segment| segment.offset),
                    )));
                    shown = timing.segments;
                }
                // The lines until the next part is there. The first answer comes before the film starts to play.
                let start = if screen > 0.0 { screen } else { continue };
                let last = part + 1 == whole;
                let on_screen = lines.iter().filter(|line| {
                    line.1 >= start - if start < PART * 1.5 { start } else { 0.0 }
                        && (last || line.1 < start + PART)
                });
                good += on_screen.filter(|line| is_right(&shown, **line)).count();
                let times = |line: &(f64, f64)| {
                    let wanted = line.1;
                    align::shown(&shown, line.0)
                        .map(move |at| (at, wanted))
                        .collect::<Vec<_>>()
                };
                let times = lines.iter().flat_map(times);
                for (at, wanted) in times.filter(|(at, _)| (start..start + PART).contains(at)) {
                    seen += 1;
                    strange += usize::from((at - wanted).abs() >= 0.45);
                }
            }
            let all = lines.iter().filter(|line| line.1 < until).count().max(1);
            let share = |right: usize| 100.0 * right as f64 / all as f64;
            let count = |segments: &[Segment]| {
                share(
                    lines
                        .iter()
                        .filter(|line| line.1 < until && is_right(segments, **line))
                        .count(),
                )
            };
            Some((
                track.id.clone(),
                first,
                [count(&UNCHANGED), share(good), count(&shown)],
                (seen, strange),
            ))
        });
        let results: Vec<_> = results.into_iter().flatten().collect();
        let mean = |index: usize| {
            results.iter().map(|one| one.2[index]).sum::<f64>() / results.len() as f64
        };
        let answers = results.iter().filter(|one| one.1.is_some()).count();
        let (seen, strange) = results
            .iter()
            .fold((0, 0), |sum, one| (sum.0 + one.3 .0, sum.1 + one.3 .1));
        println!("{film}: {} subtitles, {answers} answers | right lines: before {:.1}%, while it plays {:.1}%, at the end {:.1}% | lines at a wrong time {:.1}%", results.len(), mean(0), mean(1), mean(2), 100.0 * strange as f64 / seen.max(1) as f64);
        for (sum, index) in total.iter_mut().zip(0..3) {
            *sum += mean(index) * results.len() as f64;
        }
        total[3] += results.len() as f64;
        let mut weak: Vec<_> = results
            .iter()
            .filter(|one| one.2[1] < 85.0 || one.3 .1 > 10)
            .collect();
        weak.sort_by_key(|one| std::cmp::Reverse(one.3 .1));
        for one in weak.iter().take(8) {
            println!(
                "   {} {:.0}% first {:?} | wrong {} of {}",
                one.0, one.2[1], one.1, one.3 .1, one.3 .0
            );
        }
    }
    println!(
        "ALL {}: before {:.1}%, while it plays {:.1}%, at the end {:.1}%",
        total[3],
        total[0] / total[3],
        total[1] / total[3],
        total[2] / total[3]
    );
}

/// How exact an answer is, and how much it still changes when more is heard: one row for every subtitle, place in the
/// film and amount of sound, with how far the lines of the next two minutes are from their right times.
#[test]
#[ignore]
fn steady() {
    const HEARD: [f64; 14] = [
        9.0, 12.0, 16.0, 20.0, 25.0, 30.0, 40.0, 50.0, 60.0, 90.0, 120.0, 180.0, 300.0, 600.0,
    ];
    println!("film,track,at,heard,chance,clear,parts,offset,lines,error,spread");
    let films = setting("SYNC_FILMS");
    for film in films.split(',') {
        let known = Known::read(film);
        for share in [0.0, 0.3, 0.6] {
            let at = (known.voices.length() * share / 30.0).round() * 30.0;
            let rows = spread(&known.tracks, |track| {
                let lines = known.lines(track)?;
                let mut matching = Match::new(&track.cues, engine::RANGE);
                let mut sound = Sound::default();
                let (mut before, mut rows) = (0.0, Vec::new());
                for heard in HEARD {
                    sound.add(&known.part(at + before, at + heard));
                    before = heard;
                    let Some(timing) = matching.fit(&sound) else {
                        continue;
                    };
                    let near = lines
                        .iter()
                        .filter(|line| (at..at + 120.0).contains(&line.1));
                    let mut errors: Vec<f64> = near
                        .filter_map(|line| {
                            let shown = align::shown(&timing.segments, line.0);
                            shown
                                .map(|time| time - line.1)
                                .min_by(|a, b| a.abs().total_cmp(&b.abs()))
                        })
                        .collect();
                    errors.sort_by(f64::total_cmp);
                    let middle = |share: f64| {
                        let index = (errors.len() as f64 * share) as usize;
                        errors.get(index).copied().unwrap_or(f64::NAN)
                    };
                    let part = timing.segments.iter().rev().find(|part| part.from <= at);
                    rows.push(format!(
                        "{film},{},{at},{heard},{:.4},{},{},{:.3},{},{:.3},{:.3}",
                        track.id.replace(',', " "),
                        timing.chance(at),
                        u8::from(timing.is_clear(at)),
                        timing.segments.len(),
                        part.map_or(0.0, |part| part.offset),
                        errors.len(),
                        middle(0.5),
                        middle(0.9) - middle(0.1),
                    ));
                }
                Some(rows)
            });
            rows.into_iter()
                .flatten()
                .flatten()
                .for_each(|row| println!("{row}"));
        }
    }
}

/// Somebody watches the start of a film and goes on in the middle: how much has to be heard there until the subtitle is
/// in time, and how good the guess is for what was never heard. `SYNC_TIME` is how much of the start was heard.
#[test]
#[ignore]
fn jump() {
    const PART: f64 = 15.0;
    const MOST: f64 = 300.0;
    let films = setting("SYNC_FILMS");
    let start: f64 = setting("SYNC_TIME").parse().unwrap();
    for film in films.split(',') {
        let known = Known::read(film);
        for share in [0.2, 0.35, 0.5, 0.65, 0.8] {
            let to = (known.voices.length() * share / 30.0).round() * 30.0;
            let there = known.reference.iter().map(|cue| cue.start);
            let there = there.filter(|time| (to..to + 60.0).contains(time)).count();
            let results = spread(&known.tracks, |track| {
                let lines = known.lines(track)?;
                let mut matching = Match::new(&track.cues, engine::RANGE);
                let mut sound = Sound::default();
                if start > 0.0 {
                    sound.add(&known.part(0.0, start));
                    matching.fit(&sound);
                }
                let mut heard = 0.0;
                let mut timing = None;
                while heard < MOST && timing.is_none() {
                    sound.add(&known.part(to + heard, to + heard + PART));
                    heard += PART;
                    let fit = matching.fit(&sound);
                    timing = fit.filter(|timing| timing.is_clear(to));
                }
                let good = |from: f64, to: f64| {
                    let segments = &timing.as_ref()?.segments;
                    let there = lines.iter().filter(|line| (from..to).contains(&line.1));
                    let right = there.clone().filter(|line| is_right(segments, **line));
                    let count = there.count();
                    (count > 0).then(|| 100.0 * right.count() as f64 / count as f64)
                };
                let good = [good(start, to), good(to, to + 120.0), good(to + 120.0, 1e9)];
                if let (Some(timing), Some(0.0..=60.0)) = (&timing, good[1]) {
                    let line = lines.iter().find(|line| line.1 >= to);
                    let line = line.copied().unwrap_or_default();
                    let segments = timing.segments.iter();
                    let segments: Vec<_> = segments
                        .map(|part| {
                            format!("{:.0}s {:+.1} x{:.3}", part.from, part.offset, part.rate)
                        })
                        .collect();
                    println!(
                        "   {film} {to} {} right {:+.1} after {heard} s, chance {:.2}: {}",
                        track.id,
                        line.1 - line.0,
                        timing.chance(to),
                        segments.join(" | ")
                    );
                }
                Some((timing.is_some().then_some(heard), good))
            });
            let results: Vec<_> = results.into_iter().flatten().collect();
            let mut waits: Vec<f64> = results.iter().map(|one| one.0.unwrap_or(999.0)).collect();
            waits.sort_by(f64::total_cmp);
            let mean = |index: usize| {
                let good: Vec<f64> = results.iter().filter_map(|one| one.1[index]).collect();
                good.iter().sum::<f64>() / good.len().max(1) as f64
            };
            println!(
                "jump {film} {to} {there} {} {:.1} {:.1} {:.1} {waits:.0?}",
                results.len(),
                mean(0),
                mean(1),
                mean(2)
            );
        }
    }
}

/// How often the subtitles of another film get an answer, although there is none.
#[test]
#[ignore]
fn strangers() {
    let films = setting("SYNC_FILMS");
    let films: Vec<&str> = films.split(',').collect();
    for (index, film) in films.iter().enumerate() {
        let tracks = some(read(films[(index + 1) % films.len()], "tracks.json"));
        let heard: Vec<(f64, Vec<f32>)> = read(film, "voices.json");
        let answers = spread(&tracks, |track| {
            let mut matching = Match::new(&track.cues, engine::RANGE);
            let mut sound = Sound::default();
            let parts = heard[0].1.chunks(1875).enumerate();
            let mut answers = 0;
            for (part, scores) in parts.clone() {
                let start = part as f64 * 1875.0 * audio::HOP;
                sound.add(&Voices {
                    start,
                    scores: scores.to_vec(),
                });
                let timing = matching.fit(&sound);
                answers += usize::from(
                    timing.is_some_and(|timing| timing.is_clear((start - 60.0).max(0.0))),
                );
            }
            answers as f64 / parts.count() as f64
        });
        let any = answers.iter().filter(|share| **share > 0.0).count();
        let share = 100.0 * answers.iter().sum::<f64>() / answers.len() as f64;
        println!(
            "{film}: {any} of {} get an answer, {share:.1}% of the time",
            tracks.len()
        );
    }
}

/// Somebody gets a subtitle of another film while there are right ones, and the other way round: how much has to be
/// heard until that is known, and how often a right one is said to be wrong.
#[test]
#[ignore]
fn misfits() {
    const PART: f64 = 15.0;
    const MOST: f64 = 600.0;
    let films = setting("SYNC_FILMS");
    let films: Vec<&str> = films.split(',').collect();
    for (index, film) in films.iter().enumerate() {
        let known = Known::read(film);
        let strange: Vec<Track> = read(films[(index + 1) % films.len()], "tracks.json");
        let strange = some(strange);
        let right: Vec<&Track> = known.tracks.iter().collect();
        let right: Vec<&Track> = right
            .into_iter()
            .filter(|track| known.lines(track).is_some())
            .collect();
        let run = |target: &Track, seed: usize, stranger: Option<&Track>| {
            let helpers =
                (0..right.len()).map(|step| right[(seed * 7 + step * 3 + 1) % right.len()]);
            let mut helpers: Vec<&Track> = helpers.filter(|track| track.id != target.id).collect();
            helpers.dedup_by_key(|track| &track.id);
            helpers.truncate(4);
            helpers.splice(0..0, stranger);
            let tracks = std::iter::once(target).chain(helpers);
            let tracks = tracks.map(|track| engine::Subtitle {
                id: track.id.clone(),
                cues: track.cues.clone(),
                can_replace: false,
            });
            let mut job = engine::Job::new(engine::Request::of(tracks.collect()), Arc::default());
            let mut sound = Sound::default();
            let mut heard = 0.0;
            while heard < MOST {
                sound.add(&known.part(heard, heard + PART));
                heard += PART;
                if job.answer(&sound).is_some() {
                    return (heard, true);
                }
                if job.is_hopeless(&Sound::default(), 0.0) {
                    return (heard, false);
                }
            }
            (999.0, true)
        };
        let numbered: Vec<(usize, &Track)> = strange.iter().enumerate().collect();
        let mut found = spread(&numbered, |(seed, target)| run(target, *seed, None));
        let answered = found.iter().filter(|one| one.1 && one.0 < 999.0).count();
        found.sort_by(|a, b| a.0.total_cmp(&b.0));
        let numbered: Vec<(usize, &Track)> = right.iter().copied().enumerate().collect();
        let blamed = spread(&numbered, |(seed, target)| {
            (
                target.id.clone(),
                run(target, *seed, Some(&strange[seed % strange.len()])),
            )
        });
        let wrong: Vec<_> = blamed
            .iter()
            .filter(|one| !one.1 .1)
            .map(|one| &one.0)
            .collect();
        println!(
            "{film}: strange ones are known after {:?} s, {answered} got an answer | {} of {} right ones are blamed {wrong:?}",
            found.iter().map(|one| one.0).collect::<Vec<_>>(),
            wrong.len(),
            blamed.len()
        );
    }
}

/// The whole way, with a player that opens a film from the network: how long it takes from the start of the film
/// until the subtitle is in time. `SYNC_TRACKS` are the subtitles to try, one after the other.
#[test]
#[ignore]
fn player() {
    let film = setting("SYNC_FILMS");
    let address: Film = read(&film, "film.json");
    let tracks: Vec<Track> = read(&film, "tracks.json");
    let mpv = libmpv2::Mpv::with_initializer(|options| {
        options.set_property("vo", "null")?;
        options.set_property("ao", "null")?;
        if let Ok(room) = std::env::var("SYNC_ROOM") {
            options.set_property("demuxer-max-bytes", room.as_str())?;
        }
        Ok(())
    })
    .unwrap();
    let mpv = Arc::new(mpv);
    let started = Instant::now();
    let sync = SubtitleSync::new(
        move |event, value| println!("> {:.2?} {event} {value}", started.elapsed()),
        Some(mpv.clone()),
    );
    let from = std::env::var("SYNC_TIME").unwrap_or_else(|_| "0".into());
    let request = |id: u64, tracks: &[&Track]| {
        let tracks: Vec<_> = tracks
            .iter()
            .map(|track| {
                let cues: Vec<_> = track
                    .cues
                    .iter()
                    .map(|cue| (cue.start, cue.end, cue.length))
                    .collect();
                serde_json::json!({ "id": track.id, "cues": cues })
            })
            .collect();
        serde_json::json!({ "id": id, "url": address.url, "audioTrack": 0, "tracks": tracks })
    };
    mpv.command(
        "loadfile",
        &[&address.url, "replace", "-1", &format!("start=+{from}")],
    )
    .unwrap();
    // The app asks before the subtitles are there.
    sync.start(Some(&request(1, &[])));
    let seconds: u64 = std::env::var("SYNC_SECONDS").map_or(15, |seconds| seconds.parse().unwrap());
    for (index, id) in setting("SYNC_TRACKS").split(',').enumerate() {
        let track = tracks.iter().find(|track| track.id == id).unwrap();
        println!("{:.2?} {id}", started.elapsed());
        sync.start(Some(&request(index as u64 + 2, &[track])));
        thread::sleep(Duration::from_secs(seconds));
        let time: f64 = mpv.get_property("time-pos").unwrap_or(-1.0);
        let room: i64 = mpv.get_property("demuxer-max-bytes").unwrap_or(-1);
        println!(
            "{:.2?} the film is at {time:.1} s, room for {} MB",
            started.elapsed(),
            room >> 20
        );
    }
    sync.cancel();
}

/// Whether a part that is read from its place in the file is heard at the right time: every file in `SYNC_FILES`,
/// compared with the same file read as a whole.
#[test]
#[ignore]
fn direct() {
    let tools = PathBuf::from(setting("SYNC_TOOLS"));
    let never = AtomicBool::new(false);
    for file in setting("SYNC_FILES").split(',') {
        let name = file.rsplit(['/', '\\']).next().unwrap_or(file);
        let whole = audio::Audio::open(&tools, file, 0, &never).unwrap();
        let whole = whole.samples(&tools, 0.0, 420.0, Duration::from_secs(60), &never);
        let whole = audio::hear(0.0, &whole.unwrap());
        let source = super::source::Local::open(file.as_ref()).unwrap();
        let reader = super::source::Reader::new(source, Vec::new());
        let contents = super::embedded::read(reader, 0);
        let Some(direct) = contents.ok().and_then(|contents| contents.sound) else {
            println!("{name}: no places");
            continue;
        };
        let direct = Arc::new(direct);
        let mut found = Vec::new();
        for start in [0.0, 1.0, 83.7, 200.0, 385.0] {
            let bytes = direct.bytes(start, 30.0) >> 10;
            let started = Instant::now();
            let mut heard: Option<Voices> = None;
            let mut first = Duration::ZERO;
            let way = audio::Way::Direct(direct.clone());
            let how = (
                &*tools,
                name.starts_with(['a', 'e', 'd', 't']) && !name.contains("aac"),
            );
            let part = way.follow(
                how,
                (start, 30.0),
                Duration::from_secs(20),
                &never,
                |voices| {
                    if heard.is_none() {
                        first = started.elapsed();
                    }
                    heard = Some(voices);
                    true
                },
            );
            let Some(voices) = heard.filter(|_| part.is_ok()) else {
                found.push(format!("{start} {part:?}"));
                continue;
            };
            let at = (voices.start / audio::HOP).round() as i32;
            let far = |lag: &i32| {
                let pairs = (100..voices.scores.len()).filter_map(|index| {
                    let other = usize::try_from(at + index as i32 + lag).ok()?;
                    Some((voices.scores[index] - whole.scores.get(other)?).abs())
                });
                let (sum, pairs) = pairs.fold((0.0, 0), |all, one| (all.0 + one, all.1 + 1));
                sum / pairs.max(1) as f32
            };
            let best = (-300..=300)
                .min_by(|a, b| far(a).total_cmp(&far(b)))
                .unwrap();
            found.push(format!(
                "{:.2}+{:.1}s late {:+.3} ({:.3}) {first:.0?}/{:.0?} {bytes} KB",
                voices.start,
                voices.length(),
                -f64::from(best) * audio::HOP,
                far(&best),
                started.elapsed(),
            ));
        }
        println!("{name}: {}", found.join(" | "));
    }
}

/// Saves what a real film tells without all of it: the subtitles inside it, and what is heard in parts all over it.
/// `SYNC_FILM` is its address, and `SYNC_PARTS` says how many parts of half a minute.
#[test]
#[ignore]
fn parts() {
    let (address, name) = (setting("SYNC_FILM"), setting("SYNC_NAME"));
    let count: usize = setting("SYNC_PARTS").parse().unwrap();
    let tools = PathBuf::from(setting("SYNC_TOOLS"));
    let never = AtomicBool::new(false);
    let (file, start) = super::source::Http::open(&address).unwrap();
    let contents = super::embedded::read(super::source::Reader::new(file, start), 0).unwrap();
    let inside: Vec<_> = contents
        .subtitles
        .iter()
        .map(|track| serde_json::json!({ "id": track.language, "text": track.text, "cues": track.cues }))
        .collect();
    fs::create_dir_all(folder(&name)).unwrap();
    let save = |file: &str, what: &serde_json::Value| {
        fs::write(folder(&name).join(file), what.to_string()).unwrap();
    };
    save("inside.json", &serde_json::json!(inside));
    for track in &contents.subtitles {
        println!(
            "{} {} {} lines",
            track.language,
            track.text,
            track.cues.len()
        );
    }
    let sound = Arc::new(contents.sound.expect("no places of the sound"));
    let end = contents.subtitles.iter().flat_map(|track| &track.cues);
    let end = end.map(|cue| cue.end).fold(600.0, f64::max);
    let places: Vec<f64> = (0..count)
        .map(|part| 60.0 + part as f64 * (end - 120.0) / count as f64)
        .collect();
    let heard = spread(&places, |start| {
        let mut heard = None;
        let way = audio::Way::Direct(sound.clone());
        let result = way.follow(
            (&tools, true),
            (*start, 30.0),
            Duration::from_secs(60),
            &never,
            |voices| {
                heard = Some((voices.start, voices.scores));
                true
            },
        );
        println!(
            "{start:.0} {result:?} {}",
            heard.as_ref().map_or(0, |one| one.1.len())
        );
        heard
    });
    let heard: Vec<_> = heard.into_iter().flatten().collect();
    save("parts.json", &serde_json::json!(heard));
}

/// What somebody sees who watches ten minutes of a film from many places, with lines that are a little early or late: the
/// changes of the timing, and where the lines are in the end. The right lines are in `reference.json`. With `SYNC_INSIDE`
/// the subtitles inside the file are as early or late, as in some files. `SYNC_DRIFT` is how many seconds later the lines
/// come after an hour.
#[test]
#[ignore]
fn small_steps() {
    let film = setting("SYNC_NAME");
    let lines: Vec<Cue> = read(&film, "reference.json");
    let heard: Vec<(f64, Vec<f32>)> = read(&film, "voices.json");
    let scores = &heard[0].1;
    let half = (30.0 / audio::HOP) as usize;
    let drift = std::env::var("SYNC_DRIFT").map_or(0.0, |drift| drift.parse().unwrap());
    let runs: Vec<(usize, f64)> = (0..scores.len() / half - 20)
        .step_by(20)
        .flat_map(|first| [-0.25, 0.0, 0.25].map(|by| (first, by)))
        .collect();
    let said = spread(&runs, |(first, by)| {
        let late = |time: f64| time + by + time / 3600.0 * drift;
        let cues = lines
            .iter()
            .map(|line| Cue::new(late(line.start), late(line.end)));
        let track = engine::Subtitle {
            id: "a".to_owned(),
            cues: cues.collect(),
            can_replace: false,
        };
        let mut job = engine::Job::new(engine::Request::of(vec![track]), Arc::default());
        job.inside = std::env::var("SYNC_INSIDE").ok().map(|_| engine::Answer {
            id: "a".to_owned(),
            segments: vec![Segment {
                from: 0.0,
                rate: 1.0,
                offset: 0.0,
            }],
        });
        let mut sound = Sound::default();
        let mut shown = Vec::new();
        let mut segments = None;
        let (mut right, mut all) = (0, 0);
        for block in *first..first + 20 {
            sound.add(&Voices {
                start: (block * half) as f64 * audio::HOP,
                scores: scores[block * half..(block + 1) * half].to_vec(),
            });
            let answer = job.answer(&sound);
            if let Some(answer) = answer.filter(|answer| job.show(answer)) {
                let minutes = (block + 1 - first) as f64 / 2.0;
                shown.push(format!("{minutes}m {:+.2}", answer.segments[0].offset + by));
                segments = Some(answer.segments);
            }
            // The half minute that is on screen until more is heard.
            let from = block as f64 * 30.0;
            let seen = lines
                .iter()
                .filter(|line| (from..from + 30.0).contains(&line.start));
            for (line, segments) in seen.zip(std::iter::repeat(&segments)) {
                let Some(segments) = segments else { continue };
                let mut at = align::shown(segments, late(line.start));
                all += 1;
                right += u32::from(at.any(|at| (at - line.start).abs() <= 0.15));
            }
        }
        let text = format!("{:>5}s {by:+.2}: {}", first * 30, shown.join(", "));
        (text, shown.len(), right, all)
    });
    for (text, ..) in &said {
        println!("{text}");
    }
    let moves: usize = said.iter().map(|one| one.1).sum();
    let (right, all) = said
        .iter()
        .fold((0, 0), |sum, one| (sum.0 + one.2, sum.1 + one.3));
    println!(
        "all: {:.2} answers in ten minutes, {:.1}% of the lines within 0.15 s",
        moves as f64 / said.len() as f64,
        f64::from(right) / f64::from(all) * 100.0
    );
}
