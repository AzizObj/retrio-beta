//! Decides when a streaming server that stopped by itself starts again without asking the person.

use std::{
    cell::RefCell,
    collections::VecDeque,
    time::{Duration, Instant},
};

const MOST: usize = 3;
const WITHIN: Duration = Duration::from_secs(10 * 60);

#[derive(Default)]
pub struct Restarts(RefCell<VecDeque<Instant>>);

impl Restarts {
    /// A server that keeps stopping is a problem that the person has to know about.
    pub fn allow(&self, now: Instant) -> bool {
        let mut times = self.0.borrow_mut();
        times.retain(|time| now.saturating_duration_since(*time) < WITHIN);
        if times.len() >= MOST {
            return false;
        }
        times.push_back(now);
        true
    }

    pub fn any(&self, now: Instant) -> bool {
        let times = self.0.borrow();
        times
            .iter()
            .any(|time| now.saturating_duration_since(*time) < WITHIN)
    }

    /// The person asked for another try, so the count starts again.
    pub fn forget(&self) {
        self.0.borrow_mut().clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_the_person_only_when_the_server_keeps_stopping() {
        let restarts = Restarts::default();
        let start = Instant::now();
        assert!((0..3).all(|second| restarts.allow(start + Duration::from_secs(second))));
        assert!(!restarts.allow(start + Duration::from_secs(4)));
        // The first of them is long ago now.
        assert!(restarts.allow(start + WITHIN));
        assert!(!restarts.allow(start + WITHIN));
        assert!(restarts.any(start + WITHIN));
        assert!(!restarts.any(start + WITHIN * 2));
        restarts.forget();
        assert!(!restarts.any(start + WITHIN));
        assert!(restarts.allow(start + WITHIN));
    }
}
