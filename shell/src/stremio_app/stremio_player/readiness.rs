//! Matches playback events to the newest request and reports when its first picture is ready.

use std::ops::RangeInclusive;

#[derive(Default)]
pub(super) struct Readiness {
    number: u64,
    entries: Vec<RangeInclusive<i64>>,
    playing: Option<i64>,
    loaded: bool,
    reported: bool,
}

impl Readiness {
    pub fn begin(&mut self) -> u64 {
        self.number += 1;
        self.entries.clear();
        self.reported = false;
        self.number
    }

    pub fn opened(&mut self, entry: i64) {
        self.entries.push(entry..=entry);
    }

    fn owns(&self, entry: i64) -> bool {
        self.entries.iter().any(|range| range.contains(&entry))
    }

    pub fn current(&self) -> Option<u64> {
        self.current_entry()?;
        Some(self.number)
    }

    pub fn current_entry(&self) -> Option<i64> {
        self.playing.filter(|&entry| self.owns(entry))
    }

    pub fn start(&mut self, entry: i64) -> Option<u64> {
        self.playing = Some(entry);
        self.loaded = false;
        self.current()
    }

    pub fn loaded(&mut self) -> Option<u64> {
        self.loaded = true;
        self.current()
    }

    pub fn restart(&mut self) -> Option<u64> {
        let number = self.current()?;
        if !self.loaded || self.reported {
            return None;
        }
        self.reported = true;
        Some(number)
    }

    pub fn end(&mut self, entry: i64, inserted: i64, count: i32) -> Option<u64> {
        if self.playing == Some(entry) {
            self.playing = None;
            self.loaded = false;
        }
        if !self.owns(entry) {
            return None;
        }
        if count > 0 {
            self.entries
                .push(inserted..=inserted + i64::from(count) - 1);
        }
        Some(self.number)
    }

    pub fn recover(&mut self, entry: i64, has_picture: bool) -> Option<u64> {
        if self.playing != Some(entry) {
            self.start(entry);
        }
        if has_picture {
            self.loaded();
        }
        self.current()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_for_a_restart_after_loading_and_ignores_seeks() {
        let mut state = Readiness::default();
        assert_eq!(state.begin(), 1);
        state.opened(12);
        assert_eq!(state.start(12), Some(1));
        assert_eq!(state.restart(), None);
        assert_eq!(state.loaded(), Some(1));
        assert_eq!(state.restart(), Some(1));
        assert_eq!(state.restart(), None);
    }

    #[test]
    fn late_events_of_an_old_open_do_not_count() {
        for old_had_started in [false, true] {
            let mut state = Readiness::default();
            state.begin();
            state.opened(12);
            if old_had_started {
                state.start(12);
                state.loaded();
            }
            assert_eq!(state.begin(), 2);
            state.opened(13);
            if !old_had_started {
                assert_eq!(state.start(12), None);
            }
            assert_eq!(state.loaded(), None);
            assert_eq!(state.restart(), None);
            assert_eq!(state.end(12, 20, 1), None);
            assert_eq!(state.start(20), None);
            assert_eq!(state.loaded(), None);
            assert_eq!(state.restart(), None);
            assert_eq!(state.start(13), Some(2));
            assert_eq!(state.end(12, 0, 0), None);
            assert_eq!(state.loaded(), Some(2));
            assert_eq!(state.restart(), Some(2));
        }
    }

    #[test]
    fn only_the_last_open_needs_to_start() {
        let mut state = Readiness::default();
        for entry in 1..=3 {
            state.begin();
            state.opened(entry);
        }
        assert_eq!(state.start(3), Some(3));
        assert_eq!(state.loaded(), Some(3));
        assert_eq!(state.restart(), Some(3));
    }

    #[test]
    fn playlist_entries_and_nested_redirects_keep_the_open_number() {
        let mut state = Readiness::default();
        state.begin();
        state.opened(1);
        state.start(1);
        assert_eq!(state.end(1, 4, 2), Some(1));
        assert_eq!(state.start(4), Some(1));
        assert_eq!(state.end(4, 8, 1), Some(1));
        assert_eq!(state.start(8), Some(1));
        assert_eq!(state.loaded(), Some(1));
        assert_eq!(state.restart(), Some(1));
        assert_eq!(state.end(8, 0, 0), Some(1));
        assert_eq!(state.start(5), Some(1));
        assert_eq!(state.loaded(), Some(1));
        assert_eq!(state.restart(), None);
    }

    #[test]
    fn close_invalidates_both_present_and_future_events_of_a_file() {
        let mut state = Readiness::default();
        state.begin();
        state.opened(1);
        state.start(1);
        state.loaded();
        assert_eq!(state.begin(), 2);
        assert_eq!(state.restart(), None);
        assert_eq!(state.end(1, 4, 1), None);
        assert_eq!(state.start(4), None);
        assert_eq!(state.loaded(), None);
        assert_eq!(state.restart(), None);
    }

    #[test]
    fn overflow_with_no_readable_position_preserves_a_known_load() {
        let mut state = Readiness::default();
        state.begin();
        state.opened(1);
        assert_eq!(state.recover(1, false), Some(1));
        assert_eq!(state.restart(), None);
        assert_eq!(state.loaded(), Some(1));
        assert_eq!(state.recover(1, false), Some(1));
        assert_eq!(state.restart(), Some(1));
    }
}
