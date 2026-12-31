//! The sound of what the player holds. It costs nothing, because it was downloaded for the picture already.

use libmpv2::Mpv;
use serde::Deserialize;

/// A part of the video that the player holds, in seconds.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Held {
    pub start: f64,
    pub end: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
struct Cache {
    #[serde(default)]
    seekable_ranges: Vec<Seekable>,
}

#[derive(Deserialize)]
struct Seekable {
    start: f64,
    end: f64,
}

/// The parts that the player holds. After a jump there are more of them.
pub fn held(mpv: &Mpv) -> anyhow::Result<Vec<Held>> {
    match mpv.get_property::<String>("demuxer-cache-state") {
        Ok(state) => read(&state),
        // Nothing is open.
        Err(_) => Ok(Vec::new()),
    }
}

fn read(state: &str) -> anyhow::Result<Vec<Held>> {
    let cache: Cache = serde_json::from_str(state)?;
    let held = |range: &Seekable| Held {
        start: range.start,
        end: range.end,
    };
    Ok(cache.seekable_ranges.iter().map(held).collect())
}

/// Right after the start the player may not know where the viewer is yet.
pub fn around(ranges: &[Held], viewer: Option<f64>) -> Option<Held> {
    match viewer {
        Some(at) => ranges
            .iter()
            .find(|range| range.start - 1.0 <= at && at <= range.end + 1.0),
        None => ranges.last(),
    }
    .copied()
}

/// The sound as one channel, and the second where it really starts.
pub struct Heard {
    pub start: f64,
    pub samples: Vec<i16>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_parts_that_the_player_holds_after_a_jump() {
        let state = r#"{"cache-end":700.0,"bof-cached":true,"eof-cached":false,
            "seekable-ranges":[{"start":600.0,"end":700.0},{"start":0.0,"end":60.0}]}"#;
        let held: Vec<_> = read(state)
            .unwrap()
            .iter()
            .map(|h| (h.start, h.end))
            .collect();
        assert_eq!(held, [(600.0, 700.0), (0.0, 60.0)]);
        assert_eq!(read(r#"{"idle":true}"#).unwrap(), []);
    }
}
