//! Decides when to wait, retry, or ask for help while opening the page.

use std::time::Duration;

pub enum Event {
    Ready,
    LoadFailed(String),
    Timeout(u64),
    Retry(u64),
}

#[derive(Debug, PartialEq, Eq)]
pub enum Step {
    Nothing,
    WaitForPage { number: u64, time: Duration },
    RetryAfter { number: u64, time: Duration },
    RetryNow,
    Ask(String),
}

#[derive(Default)]
enum Phase {
    #[default]
    Idle,
    Loading,
    WaitingToRetry,
    Asking,
    Ready,
}

#[derive(Default)]
pub struct StartWatch {
    phase: Phase,
    number: u64,
    retries: usize,
}

impl StartWatch {
    pub fn is_ready(&self) -> bool {
        matches!(self.phase, Phase::Ready)
    }

    pub fn opened(&mut self) -> Step {
        self.retries = 0;
        self.wait(30)
    }

    pub fn retried(&mut self) -> Step {
        self.retries = self.retries.saturating_add(1);
        self.wait(15)
    }

    pub fn event(&mut self, event: Event) -> Step {
        if self.is_ready() {
            return Step::Nothing;
        }
        match event {
            Event::Ready => {
                self.phase = Phase::Ready;
                self.retries = 0;
                Step::Nothing
            }
            Event::LoadFailed(detail) if matches!(self.phase, Phase::Loading) => {
                self.failed(detail)
            }
            Event::Timeout(number)
                if number == self.number && matches!(self.phase, Phase::Loading) =>
            {
                if self.retries == 0 {
                    self.failed(String::new())
                } else {
                    self.ask(String::new())
                }
            }
            Event::Retry(number)
                if number == self.number && matches!(self.phase, Phase::WaitingToRetry) =>
            {
                self.phase = Phase::Asking;
                Step::RetryNow
            }
            _ => Step::Nothing,
        }
    }

    fn wait(&mut self, seconds: u64) -> Step {
        self.phase = Phase::Loading;
        self.number += 1;
        Step::WaitForPage {
            number: self.number,
            time: Duration::from_secs(seconds),
        }
    }

    fn failed(&mut self, detail: String) -> Step {
        let Some(seconds) = [2, 5].get(self.retries) else {
            return self.ask(detail);
        };
        self.phase = Phase::WaitingToRetry;
        self.number += 1;
        Step::RetryAfter {
            number: self.number,
            time: Duration::from_secs(*seconds),
        }
    }

    fn ask(&mut self, detail: String) -> Step {
        self.phase = Phase::Asking;
        Step::Ask(detail)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wait(number: u64, seconds: u64) -> Step {
        Step::WaitForPage {
            number,
            time: Duration::from_secs(seconds),
        }
    }

    fn after(number: u64, seconds: u64) -> Step {
        Step::RetryAfter {
            number,
            time: Duration::from_secs(seconds),
        }
    }

    #[test]
    fn two_load_failures_retry_and_the_third_asks() {
        let mut watch = StartWatch::default();
        let failure = || Event::LoadFailed("details".into());
        assert_eq!(watch.opened(), wait(1, 30));
        assert_eq!(watch.event(failure()), after(2, 2));
        assert_eq!(watch.event(failure()), Step::Nothing);
        assert_eq!(watch.event(Event::Retry(2)), Step::RetryNow);
        assert_eq!(watch.event(Event::Retry(2)), Step::Nothing);
        assert_eq!(watch.retried(), wait(3, 15));
        assert_eq!(watch.event(failure()), after(4, 5));
        assert_eq!(watch.event(Event::Retry(4)), Step::RetryNow);
        assert_eq!(watch.retried(), wait(5, 15));
        assert_eq!(watch.event(failure()), Step::Ask("details".into()));
    }

    #[test]
    fn first_timeout_retries_then_the_next_asks() {
        let mut watch = StartWatch::default();
        watch.opened();
        assert_eq!(watch.event(Event::Timeout(1)), after(2, 2));
        assert_eq!(watch.event(Event::Retry(2)), Step::RetryNow);
        watch.retried();
        assert_eq!(watch.event(Event::Timeout(1)), Step::Nothing);
        assert_eq!(watch.event(Event::Timeout(3)), Step::Ask(String::new()));
    }

    #[test]
    fn readiness_and_reopening_discard_old_timers() {
        let mut watch = StartWatch::default();
        assert!(!watch.is_ready());
        watch.opened();
        assert_eq!(watch.event(Event::Timeout(1)), after(2, 2));
        assert_eq!(watch.event(Event::Ready), Step::Nothing);
        assert!(watch.is_ready());
        assert_eq!(watch.event(Event::Timeout(1)), Step::Nothing);
        assert_eq!(watch.event(Event::Retry(2)), Step::Nothing);
        assert_eq!(watch.event(Event::LoadFailed("late".into())), Step::Nothing);
        assert_eq!(watch.opened(), wait(3, 30));
        assert!(!watch.is_ready());
        assert_eq!(watch.event(Event::Retry(2)), Step::Nothing);
        assert_eq!(watch.event(Event::Timeout(3)), after(4, 2));
    }

    #[test]
    fn can_become_ready_while_a_retry_question_is_open() {
        let mut watch = StartWatch::default();
        watch.opened();
        watch.retried();
        assert_eq!(watch.event(Event::Timeout(2)), Step::Ask(String::new()));
        assert!(!watch.is_ready());
        assert_eq!(watch.event(Event::Ready), Step::Nothing);
        assert!(watch.is_ready());
        assert_eq!(watch.event(Event::LoadFailed("late".into())), Step::Nothing);
    }
}
