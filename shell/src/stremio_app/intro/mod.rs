//! Finds the parts of an episode that a person may want to skip: the intro, the credits, and what stands around them.
//!
//! The names of the chapters are the best answer. Without them the sound is: the intro and the credits are what an
//! episode shares with the others of the show. They are learned from the second episode on.
//!
//! - `parts`: what can be skipped.
//! - `chapters`: reads the names of the chapters.
//! - `print`: turns the sound into numbers that can be compared.
//! - `matching`: finds the sound that two prints share.
//! - `window`: the start or the end of the episode that plays now.
//! - `memory`: what is known about the shows.
//! - `lab`: tries all of this with real videos.

mod chapters;
#[cfg(test)]
mod lab;
mod matching;
mod memory;
mod parts;
mod print;
mod window;

use crate::stremio_app::{
    ffmpeg,
    held_sound::{self, Held},
    page,
    stremio_server::engine::{is_starting, is_video},
    subtitle_sync::{
        audio,
        direct::{Direct, HeldSound, Keeper, Part, HELD_AT_ONCE},
    },
};
use flume::{Receiver, RecvTimeoutError, Sender};
use libmpv2::Mpv;
use memory::{Memory, Recording, Show, Side};
use parts::{Kind, Part as Skippable};
use serde::{Deserialize, Serialize};
use std::{
    ops::Range,
    sync::Arc,
    thread,
    time::{Duration, Instant},
};
use window::Window;

const CHECK: Duration = Duration::from_secs(2);
/// A video that does not play after so long is somewhere else, such as on a television.
const OPENING: Duration = Duration::from_secs(60);
const MOST_FAILURES: usize = 3;
/// The index of the video is asked for again after so long, then after twice as long, and so many times at most.
const INDEX_WAIT: Duration = Duration::from_secs(4);
const INDEX_TRIES: u32 = 5;
/// A shorter part is not worth asking for. The engine gives so little at once only of the heaviest videos.
const SHORTEST_HELD: f64 = 5.0;
/// A part that its keeper doesn't have is asked for again after so long, and so many times. Then it is given up, and
/// the rest of the video still counts.
const GONE_WAIT: Duration = Duration::from_secs(10);
const GONE_TRIES: u32 = 3;

/// The episode that plays now.
#[derive(Serialize, Deserialize, Debug, Clone, Eq, PartialEq)]
pub struct Request {
    /// The web UI counts what it opens. The answer about the video before can come late.
    pub playback: u32,
    pub show: String,
    /// Empty when the video belongs to no show that could be learned.
    pub season: String,
    pub episode: String,
}

/// What the web UI learns about an episode, every time that something changes.
#[derive(Serialize)]
struct Answer<'a> {
    playback: u32,
    parts: &'a [Skippable],
}

/// The part that the player talks to. The work is done by a thread of its own.
pub struct IntroFinder {
    requests: Sender<(Request, String)>,
}

impl IntroFinder {
    pub fn new(mpv: Arc<Mpv>, responses: Sender<String>) -> Self {
        let (requests, receiver) = flume::unbounded();
        thread::spawn(move || match Memory::new() {
            Ok(memory) => Worker::new(mpv, memory, responses).run(&receiver),
            Err(error) => eprintln!("Cannot find intros: {error:#}"),
        });
        Self { requests }
    }

    /// `url` is the address of the video that the player opens.
    pub fn find(&self, request: Request, url: String) {
        self.requests.send((request, url)).ok();
    }
}

struct Worker {
    mpv: Arc<Mpv>,
    memory: Memory,
    responses: Sender<String>,
}

struct Job {
    since: Instant,
    request: Request,
    url: String,
    show: Show,
    /// Where the sound of every part of the video is.
    direct: Option<Arc<Direct>>,
    /// How often that was asked for in vain, and when it is asked for again.
    index: (u32, Instant),
    /// Only after the player opened the video.
    episode: Option<Episode>,
    /// What the web UI knows.
    said: Vec<Skippable>,
    /// The start of the episode is remembered already.
    kept: bool,
    failures: usize,
    /// For the start and for the end.
    gone: [Gone; 2],
}

impl Job {
    fn add(&mut self, side: usize, part: &Range<f64>, sound: &held_sound::Heard) {
        let Some(episode) = self.episode.as_mut() else {
            return;
        };
        let known = [&self.show.start, &self.show.end][side];
        let window = &mut *episode.windows()[side];
        window.add(part, sound);
        window.compare(
            known.themes(),
            known.episodes_besides(&self.request.episode),
        );
    }
}

/// What is known about the video that is open.
struct Episode {
    duration: f64,
    /// The parts that the video names.
    named: Vec<Skippable>,
    start: Window,
    end: Window,
}

impl Episode {
    fn new(duration: f64, named: Vec<Skippable>) -> Self {
        Self {
            duration,
            named,
            start: Window::start(duration),
            end: Window::end(duration),
        }
    }

    fn windows(&mut self) -> [&mut Window; 2] {
        [&mut self.start, &mut self.end]
    }

    fn is_complete(&self) -> bool {
        self.start.is_complete() && self.end.is_complete()
    }

    /// The parts in the order of the video. The names of the video count more than the sound.
    fn parts(&self) -> Vec<Skippable> {
        let mut parts = self.named.clone();
        let mut add = |kind: Kind, part: Range<f64>| {
            let is_free = |known: &Skippable| {
                known.kind != kind && (known.to <= part.start + 1.0 || known.from >= part.end - 1.0)
            };
            if parts.iter().all(is_free) {
                parts.push(Skippable::heard(kind, part.start, part.end));
            }
        };
        if let Some(intro) = self.start.theme() {
            add(Kind::Intro, intro);
        }
        if let Some(credits) = self.end.theme() {
            // Anything that can be heard behind them is a scene, however short it is.
            let end = if self.end.is_silent_from(credits.end) {
                self.duration
            } else {
                credits.end
            };
            add(Kind::Credits, credits.start..end);
        }
        parts.sort_by(|a, b| a.from.total_cmp(&b.from));
        parts
    }

    /// Keeps how this episode sounds for the next ones. True if there is something new.
    fn teach(&self, show: &mut Show, request: &Request) -> bool {
        let start = teach(
            &self.start,
            &mut show.start,
            self.named(Kind::Intro),
            request,
        );
        let end = teach(&self.end, &mut show.end, self.named(Kind::Credits), request);
        start || end
    }

    fn named(&self, kind: Kind) -> Option<Range<f64>> {
        let part = self.named.iter().find(|part| part.kind == kind)?;
        Some(part.from..part.to)
    }
}

/// `named` is the part that the video itself names, so its sound is the right one for sure.
fn teach(window: &Window, side: &mut Side, named: Option<Range<f64>>, request: &Request) -> bool {
    let theme = named
        .or_else(|| window.theme())
        .filter(|_| !window.is_known());
    let theme = theme.and_then(|theme| window.sound(&theme));
    let recording = window.recording(&request.episode);
    let is_new = theme.is_some() || recording.is_some();
    if let Some(theme) = theme {
        side.add_theme(Recording::new(&request.season, theme));
    }
    if let Some(recording) = recording {
        side.add_episode(recording);
    }
    is_new
}

/// Which part was not with its keeper, how often, and when it is asked for again.
struct Gone {
    start: f64,
    times: u32,
    again: Instant,
}

impl Gone {
    fn new(now: Instant) -> Self {
        Self {
            start: 0.0,
            times: 0,
            again: now,
        }
    }

    /// False as long as it is worth asking for the part again, a little later.
    fn gives_up(&mut self, part: &Range<f64>, now: Instant) -> bool {
        if self.start != part.start {
            (self.start, self.times) = (part.start, 0);
        }
        self.times += 1;
        if self.times < GONE_TRIES {
            self.again = now + GONE_WAIT;
            return false;
        }
        self.times = 0;
        true
    }
}

/// What the keeper says about the next part.
enum Next {
    Sound(Range<f64>, Part),
    /// It may still be on its way.
    Gone(Range<f64>),
}

/// The next part that the player holds and the window still needs, in the order of the video. A part without sound
/// is not asked for again.
fn next_sound(
    window: &mut Window,
    direct: &Direct,
    keeper: &Keeper,
    held: &[Held],
) -> Option<anyhow::Result<Next>> {
    let arrived = held.iter().filter_map(|held| {
        let mut arrived = direct.arrived(*held)?;
        // Nothing comes behind the last piece of the video to tell that all of it is there. Its keeper knows.
        if window.is_last(held.end) {
            arrived.end = held.end;
        }
        Some(arrived)
    });
    let arrived: Vec<Held> = arrived.collect();
    loop {
        let (_, wanted) = window.next_part(&arrived)?;
        let fits = direct.within(keeper, wanted.clone(), HELD_AT_ONCE);
        let is_worth =
            |part: &Range<f64>| part.end == wanted.end || part.end - part.start >= SHORTEST_HELD;
        let Some(part) = fits.filter(is_worth) else {
            window.lose(&wanted);
            continue;
        };
        match direct.kept(keeper, &part) {
            Ok(HeldSound::Sound(sound)) => return Some(Ok(Next::Sound(part, sound))),
            Ok(HeldSound::Silent) => window.skip(&part),
            Ok(HeldSound::Gone | HeldSound::Cut(_)) => return Some(Ok(Next::Gone(part))),
            Err(error) => return Some(Err(error)),
        }
    }
}

impl Worker {
    fn new(mpv: Arc<Mpv>, memory: Memory, responses: Sender<String>) -> Self {
        Self {
            mpv,
            memory,
            responses,
        }
    }

    fn run(self, requests: &Receiver<(Request, String)>) {
        let mut job: Option<Job> = None;
        loop {
            // Without an episode there is nothing to check.
            let request = if job.is_none() {
                requests.recv().map_err(|_| RecvTimeoutError::Disconnected)
            } else {
                requests.recv_timeout(CHECK)
            };
            match request {
                Ok(first) => {
                    // Only the last one still plays.
                    let (request, url) = requests.try_iter().last().unwrap_or(first);
                    if let Some(mut before) = job.take() {
                        self.remember(&mut before);
                    }
                    job = Some(self.start(request, url));
                }
                Err(RecvTimeoutError::Timeout) => (),
                Err(RecvTimeoutError::Disconnected) => break,
            }
            job = job.and_then(|mut job| {
                if self.check(&mut job) {
                    return Some(job);
                }
                self.remember(&mut job);
                None
            });
        }
    }

    fn start(&self, request: Request, url: String) -> Job {
        Job {
            since: Instant::now(),
            url,
            show: self.memory.load(&request.show),
            direct: None,
            index: (0, Instant::now()),
            request,
            episode: None,
            said: Vec::new(),
            kept: false,
            failures: 0,
            gone: [Gone::new(Instant::now()), Gone::new(Instant::now())],
        }
    }

    /// Somebody who leaves in the middle heard enough for the next episode too.
    fn remember(&self, job: &mut Job) {
        let Some(episode) = &job.episode else {
            return;
        };
        if job.request.season.is_empty() || !episode.teach(&mut job.show, &job.request) {
            return;
        }
        if let Err(error) = self.memory.save(&job.request.show, &job.show) {
            eprintln!("Cannot remember the intro: {error:#}");
        }
    }

    fn is_playing(&self, job: &Job) -> bool {
        let path = self.mpv.get_property::<String>("path");
        path.is_ok_and(|path| is_video(&path, &job.url))
    }

    /// Goes on with the job. False when there is nothing more to do.
    fn check(&self, job: &mut Job) -> bool {
        let is_opening = job.episode.is_none() && job.since.elapsed() < OPENING;
        if !self.is_playing(job) {
            // The video before can take a moment to close. Later it means that the person left.
            return is_opening;
        }
        let duration = self.mpv.get_property::<f64>("duration").unwrap_or(0.0);
        if !duration.is_finite() || duration <= 0.0 {
            return is_opening;
        }
        // Some videos tell their real length only later.
        let is_same = |episode: &Episode| (episode.duration - duration).abs() < 1.0;
        if !job.episode.as_ref().is_some_and(is_same) {
            let chapters = self.mpv.get_property::<String>("chapter-list");
            let named = chapters::parts(&chapters.unwrap_or_default(), duration);
            job.episode = Some(Episode::new(duration, named));
            self.answer(job);
        }
        // The names are all that a video without a show can tell.
        !job.request.season.is_empty() && self.listen(job)
    }

    /// Hears everything new that the player has, and looks for the parts in it. False when there is nothing more to hear.
    fn listen(&self, job: &mut Job) -> bool {
        let Some(keeper) = Keeper::of(&job.url) else {
            // Our engine has the video again as soon as it started again. Nobody else keeps what the player downloaded.
            return is_starting();
        };
        if job.direct.is_none() {
            let (tries, again) = job.index;
            if Instant::now() >= again {
                let track = self.mpv.get_property::<i64>("current-tracks/audio/id");
                match Direct::open(&job.url, track.unwrap_or(1).max(1) as usize - 1) {
                    Ok(Some(direct)) => job.direct = Some(Arc::new(direct)),
                    // Without it the sound can't be taken out of what the player downloaded.
                    Ok(None) => return false,
                    Err(error) if tries + 1 == INDEX_TRIES => {
                        eprintln!("Cannot hear the video: {error:#}");
                        return false;
                    }
                    // The video may still be busy with its own start.
                    Err(_) => job.index = (tries + 1, Instant::now() + INDEX_WAIT * (1 << tries)),
                }
            }
            if !self.is_playing(job) {
                return false;
            }
        }
        let Some(direct) = job.direct.clone() else {
            return true;
        };
        for side in 0..2 {
            let is_time = Instant::now() >= job.gone[side].again;
            if is_time && !self.hear(job, side, &direct, &keeper) {
                return false;
            }
        }
        let is_new = |episode: &Episode| episode.start.is_complete() && !job.kept;
        if job.episode.as_ref().is_some_and(is_new) {
            // The app can be closed in the middle of the episode.
            self.remember(job);
            job.kept = true;
        }
        job.episode
            .as_ref()
            .is_some_and(|episode| !episode.is_complete())
    }

    /// Hears what is new for the start (0) or the end (1) of the episode. False when it can't go on.
    fn hear(&self, job: &mut Job, side: usize, direct: &Direct, keeper: &Keeper) -> bool {
        loop {
            let Some(episode) = job.episode.as_mut() else {
                return false;
            };
            let window = &mut *episode.windows()[side];
            let Some(next) = next_sound(window, direct, keeper, &self.held()) else {
                return true;
            };
            let sound = match next {
                Ok(Next::Sound(part, frames)) => ffmpeg::folder().and_then(|tools| {
                    let sound =
                        audio::held(&tools, frames, print::RATE, false, &Default::default())?;
                    Ok((part, sound))
                }),
                Ok(Next::Gone(part)) => {
                    if !job.gone[side].gives_up(&part, Instant::now()) {
                        return true;
                    }
                    window.lose(&part);
                    continue;
                }
                Err(error) => Err(error),
            };
            // The person may have opened another video in the meantime.
            if !self.is_playing(job) {
                return false;
            }
            match sound {
                Ok((part, sound)) => {
                    job.failures = 0;
                    job.gone[side].times = 0;
                    job.add(side, &part, &sound);
                    self.answer(job);
                }
                Err(error) => {
                    eprintln!("Cannot hear the video: {error:#}");
                    job.failures += 1;
                    return job.failures < MOST_FAILURES;
                }
            }
        }
    }

    fn held(&self) -> Vec<Held> {
        held_sound::held(&self.mpv).unwrap_or_default()
    }

    /// Tells the web UI what changed.
    fn answer(&self, job: &mut Job) {
        let parts = job.episode.as_ref().map(Episode::parts);
        let parts = parts.unwrap_or_default();
        if parts == job.said {
            return;
        }
        let answer = Answer {
            playback: job.request.playback,
            parts: &parts,
        };
        self.responses
            .send(page::message("intro-state", answer))
            .ok();
        job.said = parts;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stremio_app::subtitle_sync::direct::tests::{film, Answer};
    use std::sync::atomic::Ordering;

    #[test]
    fn hears_what_is_held_in_the_order_of_the_video() {
        let (keeper, direct, held, asked) = film(&[]);
        let mut window = Window::start(1200.0);
        let next = next_sound(&mut window, &direct, &keeper, &[held]);
        let Some(Ok(Next::Sound(part, sound))) = next else {
            panic!("the engine holds it");
        };
        assert!(part.start == 0.0 && part.end == 30.0 && sound.start == 0.0);
        assert_eq!(asked.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn asks_again_later_for_a_part_that_is_not_with_the_engine() {
        let (keeper, direct, held, asked) = film(&[Answer::Gone]);
        let mut window = Window::start(1200.0);
        let next = next_sound(&mut window, &direct, &keeper, &[held]);
        let Some(Ok(Next::Gone(part))) = next else {
            panic!("the engine does not hold it");
        };
        // It may still be on its way, so it is not counted as heard.
        assert!(part.start == 0.0 && !window.is_complete());
        let next = next_sound(&mut window, &direct, &keeper, &[held]);
        assert!(matches!(next, Some(Ok(Next::Sound(..)))));
        assert_eq!(asked.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn hears_the_last_piece_of_the_video() {
        let (keeper, direct, held, _) = film(&[]);
        let mut window = Window::end(held.end);
        while let Some(next) = next_sound(&mut window, &direct, &keeper, &[held]) {
            let Ok(Next::Sound(part, _)) = next else {
                panic!("the engine holds all of it");
            };
            window.skip(&part);
        }
        assert!(window.is_complete());
    }

    #[test]
    fn gives_up_a_part_that_never_comes() {
        let now = Instant::now();
        let mut gone = Gone::new(now);
        let part = 30.0..60.0;
        assert!(!gone.gives_up(&part, now) && gone.again == now + GONE_WAIT);
        assert!(!gone.gives_up(&part, now));
        // Another part gets its own tries, after a jump for one.
        assert!(!gone.gives_up(&(300.0..330.0), now));
        assert!(!gone.gives_up(&part, now) && !gone.gives_up(&part, now));
        assert!(
            gone.gives_up(&part, now),
            "the rest of the video still counts"
        );
        assert!(!gone.gives_up(&part, now));
    }
}
