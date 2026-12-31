//! Keeps the video smooth. A step that makes the graphics card lose pictures is not used any more.

use super::{mode::Step, picture::Picture};
use libmpv2::Mpv;
use serde_json::Value;
use std::{
    collections::HashMap,
    time::{Duration, Instant},
};

/// After a change the first pictures say nothing about the speed.
const SETTLE: Duration = Duration::from_secs(1);
/// Lost pictures add up, and every check without one takes a little away. This many are too many.
const PATIENCE: f64 = 6.0;
const FORGIVEN: f64 = 0.25;
/// One bad moment of the whole computer is not the fault of the shaders.
const MOST_AT_ONCE: i64 = 4;
/// The graphics card is busy if it needs this share of the time for every picture.
const BUSY: f64 = 0.5;
/// mpv hurries to a new place in the video and loses pictures on the way. Slow shaders never bring it this far ahead.
const JUMP_SECONDS: f64 = 2.5;
/// Another program may have been the reason, so a step gets another chance with a later video.
const SECOND_CHANCE: Duration = Duration::from_secs(30 * 60);

pub struct Guard {
    /// What was too much, by the name of the step.
    limits: HashMap<&'static str, Limit>,
    lost: LostPictures,
    restarted: Instant,
    /// Where the video was at the last check.
    position: f64,
    checked: Instant,
}

struct Limit {
    /// Nothing if the step did not work at all.
    load: Option<f64>,
    since: Instant,
}

impl Default for Guard {
    fn default() -> Self {
        Self {
            limits: HashMap::new(),
            lost: LostPictures::default(),
            restarted: Instant::now(),
            position: 0.0,
            checked: Instant::now(),
        }
    }
}

impl Guard {
    /// Looks at the time since the last check and remembers the step if it was too slow.
    pub fn check(&mut self, mpv: &Mpv, step: &Step, picture: &Picture) {
        let is_on = |name: &str| mpv.get_property::<bool>(name).unwrap_or(false);
        if self.has_jumped(mpv, picture) || is_on("seeking") || is_on("core-idle") {
            self.restart();
        }
        let dropped = mpv.get_property::<i64>("frame-drop-count").unwrap_or(0);
        if self.restarted.elapsed() < SETTLE {
            self.lost = LostPictures::since(dropped);
        } else if self.lost.are_too_many(dropped) && is_busy(mpv, picture) {
            eprintln!("The upscaler is too slow: {}", step.name);
            self.limit(step, Some(picture.load()));
        }
    }

    /// Starts to count again, because something else is on screen now.
    pub fn restart(&mut self) {
        self.restarted = Instant::now();
    }

    /// For a step that did not work at all.
    pub fn block(&mut self, step: &Step) {
        self.limit(step, None);
    }

    fn limit(&mut self, step: &Step, load: Option<f64>) {
        let since = Instant::now();
        self.limits.insert(step.name, Limit { load, since });
    }

    /// Forgets old limits, or all of them.
    pub fn give_second_chances(&mut self, to_all: bool) {
        self.limits
            .retain(|_, limit| !to_all && limit.since.elapsed() < SECOND_CHANCE);
    }

    /// A smaller or slower video can still be possible.
    pub fn allows(&self, step: &Step, picture: Option<&Picture>) -> bool {
        self.limits.get(step.name).is_none_or(|limit| {
            let load = picture.map(Picture::load).zip(limit.load);
            load.is_some_and(|(load, limit)| load < limit * 0.9)
        })
    }

    pub fn was_too_slow(&self, step: &Step) -> bool {
        self.limits
            .get(step.name)
            .is_some_and(|limit| limit.load.is_some())
    }

    fn has_jumped(&mut self, mpv: &Mpv, picture: &Picture) -> bool {
        let position = mpv.get_property::<f64>("time-pos").unwrap_or(0.0);
        let expected = self.position + self.checked.elapsed().as_secs_f64() * picture.speed;
        let jumped = position > expected + JUMP_SECONDS || position + 0.1 < self.position;
        self.position = position;
        self.checked = Instant::now();
        jumped
    }
}

#[derive(Default)]
struct LostPictures {
    /// mpv's count since the start of the video.
    dropped: i64,
    score: f64,
}

impl LostPictures {
    fn since(dropped: i64) -> Self {
        Self {
            dropped,
            score: 0.0,
        }
    }

    fn are_too_many(&mut self, dropped: i64) -> bool {
        // The count starts again with every video.
        let lost = (dropped - self.dropped).clamp(0, MOST_AT_ONCE);
        self.dropped = dropped;
        self.score = if lost == 0 {
            (self.score - FORGIVEN).max(0.0)
        } else {
            self.score + lost as f64
        };
        let too_many = self.score >= PATIENCE;
        if too_many {
            self.score = 0.0;
        }
        too_many
    }
}

fn is_busy(mpv: &Mpv, picture: &Picture) -> bool {
    time_per_picture(mpv).is_some_and(|time| time > BUSY * picture.time)
}

/// The time that the graphics card needs for one picture, in milliseconds. mpv answers after the next picture and
/// does nothing else until then, so asking all the time would itself disturb the video.
pub fn time_per_picture(mpv: &Mpv) -> Option<f64> {
    let passes = mpv.get_property::<String>("vo-passes").ok()?;
    let passes: Value = serde_json::from_str(&passes).ok()?;
    let nanoseconds = passes["fresh"]
        .as_array()?
        .iter()
        .filter_map(|pass| pass["last"].as_f64());
    Some(nanoseconds.sum::<f64>() / 1e6)
}

#[cfg(test)]
mod tests {
    use super::{super::mode::Mode, *};

    /// How many checks it takes if every check finds the next number of lost pictures.
    fn checks(lost: &[i64]) -> Option<usize> {
        let mut pictures = LostPictures::default();
        let mut dropped = 0;
        (0..100).position(|check| {
            dropped += lost[check % lost.len()];
            pictures.are_too_many(dropped)
        })
    }

    #[test]
    fn gives_up_when_pictures_get_lost() {
        // Almost nothing is shown: the second check is enough.
        assert_eq!(checks(&[10]), Some(1));
        // A few are enough if it does not stop.
        assert_eq!(checks(&[1, 0, 1]), Some(9));
        assert_eq!(checks(&[1, 0, 0, 0, 0, 0]), None);
        assert_eq!(checks(&[0]), None);
    }

    #[test]
    fn forgives_one_bad_moment_and_a_new_video() {
        assert!(!LostPictures::default().are_too_many(50));
        assert!(!LostPictures::since(50).are_too_many(0));
    }

    #[test]
    fn allows_only_easier_videos_after_a_limit() {
        let step = &Mode::Natural.steps()[0];
        let hd = Picture::of_height(720.0, 2160.0);
        let full_hd = Picture::of_height(1080.0, 2160.0);
        let mut guard = Guard::default();
        assert!(guard.allows(step, None) && guard.allows(step, Some(&full_hd)));

        guard.limit(step, Some(full_hd.load()));
        assert!(guard.was_too_slow(step));
        assert!(!guard.allows(step, Some(&full_hd)));
        assert!(guard.allows(step, Some(&hd)));
        assert!(!guard.allows(step, None));

        guard.give_second_chances(false);
        assert!(!guard.allows(step, Some(&full_hd)));
        guard.give_second_chances(true);
        assert!(guard.allows(step, Some(&full_hd)));

        guard.block(step);
        assert!(!guard.allows(step, Some(&hd)) && !guard.was_too_slow(step));
    }
}
