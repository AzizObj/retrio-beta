//! The parts of an episode that a person may want to skip.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    /// What happened in the episodes before.
    Recap,
    Intro,
    Credits,
    /// What happens in the next episode.
    Preview,
}

/// In seconds.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Part {
    pub kind: Kind,
    pub from: f64,
    pub to: f64,
    /// The video itself says so. The others were heard.
    pub named: bool,
}

impl Part {
    pub fn heard(kind: Kind, from: f64, to: f64) -> Self {
        let named = false;
        Self {
            kind,
            from,
            to,
            named,
        }
    }

    pub fn named(kind: Kind, from: f64, to: f64) -> Self {
        let named = true;
        Self {
            kind,
            from,
            to,
            named,
        }
    }

    pub fn length(&self) -> f64 {
        self.to - self.from
    }
}
