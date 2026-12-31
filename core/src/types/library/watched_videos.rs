use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

/// The watched videos of a title, by their ids.
///
/// A mark stays on its video when the list of the videos changes: when an episode comes in between, when a special is
/// added at the beginning, or when another addon tells the list. Marks by the place in a list would all move.
///
/// Episodes that follow one another are kept as one run, because a series can have more than a thousand of them.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "Vec<Part>", into = "Vec<Part>")]
pub struct WatchedVideos {
    /// By what is before the last number of an id: `tt0903747:1:` has the runs `(1, 7)` and `(9, 9)`.
    runs: BTreeMap<String, Vec<(u32, u32)>>,
    others: BTreeSet<String>,
}

/// `["tt0903747:1:", 1, 7]`, or an id as it is.
#[derive(Clone, Serialize, Deserialize)]
#[serde(untagged)]
enum Part {
    Run(String, u32, u32),
    One(String),
}

impl WatchedVideos {
    pub fn contains(&self, id: &str) -> bool {
        match split(id) {
            Some((before, number)) => self
                .runs
                .get(before)
                .is_some_and(|runs| place(runs, number).is_some()),
            None => self.others.contains(id),
        }
    }

    pub fn set(&mut self, id: &str, is_watched: bool) {
        match (split(id), is_watched) {
            (Some((before, number)), true) => self.add(before, number, number),
            (Some((before, number)), false) => self.remove(before, number),
            (None, true) => {
                self.others.insert(id.to_owned());
            }
            (None, false) => {
                self.others.remove(id);
            }
        }
    }

    fn add(&mut self, before: &str, from: u32, to: u32) {
        let runs = self.runs.entry(before.to_owned()).or_default();
        let start = runs.partition_point(|run| run.1.saturating_add(1) < from);
        let end = runs.partition_point(|run| run.0 <= to.saturating_add(1));
        let touched = &runs[start..end];
        let whole = (
            touched.first().map_or(from, |run| run.0.min(from)),
            touched.last().map_or(to, |run| run.1.max(to)),
        );
        runs.splice(start..end, [whole]);
    }

    fn remove(&mut self, before: &str, number: u32) {
        let Some(runs) = self.runs.get_mut(before) else {
            return;
        };
        if let Some(at) = place(runs, number) {
            let (from, to) = runs[at];
            let left = (from < number).then(|| (from, number - 1));
            let right = (number < to).then(|| (number + 1, to));
            runs.splice(at..=at, left.into_iter().chain(right));
        }
        if runs.is_empty() {
            self.runs.remove(before);
        }
    }
}

fn place(runs: &[(u32, u32)], number: u32) -> Option<usize> {
    let at = runs.partition_point(|run| run.1 < number);
    runs.get(at).filter(|run| run.0 <= number).map(|_| at)
}

/// `tt0903747:1:7` is `tt0903747:1:` and `7`. A number that would be written in another way is no number here.
fn split(id: &str) -> Option<(&str, u32)> {
    let (before, last) = id.split_at(id.rfind(':')? + 1);
    let number = last.parse::<u32>().ok()?;
    (number.to_string() == last).then_some((before, number))
}

impl From<Vec<Part>> for WatchedVideos {
    fn from(parts: Vec<Part>) -> Self {
        let mut videos = Self::default();
        for part in parts {
            match part {
                Part::Run(before, from, to) if before.ends_with(':') && from <= to => {
                    videos.add(&before, from, to)
                }
                Part::Run(..) => {}
                Part::One(id) => videos.set(&id, true),
            }
        }
        videos
    }
}

impl From<WatchedVideos> for Vec<Part> {
    fn from(videos: WatchedVideos) -> Self {
        let runs = videos.runs.into_iter().flat_map(|(before, runs)| {
            runs.into_iter()
                .map(move |(from, to)| Part::Run(before.to_owned(), from, to))
        });
        runs.chain(videos.others.into_iter().map(Part::One))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with(ids: &[&str]) -> WatchedVideos {
        let mut videos = WatchedVideos::default();
        ids.iter().for_each(|id| videos.set(id, true));
        videos
    }

    fn text(videos: &WatchedVideos) -> String {
        serde_json::to_string(videos).unwrap()
    }

    #[test]
    fn episodes_in_a_row_are_one_run() {
        let mut videos = with(&[
            "tt1:1:2", "tt1:1:4", "tt1:1:1", "tt1:2:1", "tt1:1:3", "film",
        ]);
        assert_eq!(text(&videos), r#"[["tt1:1:",1,4],["tt1:2:",1,1],"film"]"#);
        videos.set("tt1:1:3", false);
        videos.set("tt1:2:1", false);
        videos.set("tt1:9:1", false);
        assert_eq!(text(&videos), r#"[["tt1:1:",1,2],["tt1:1:",4,4],"film"]"#);
        videos.set("tt1:1:1", false);
        videos.set("tt1:1:4", false);
        videos.set("film", false);
        assert_eq!(text(&videos), r#"[["tt1:1:",2,2]]"#);
    }

    #[test]
    fn every_id_is_found_as_it_was_written() {
        let ids = [
            "tt1:1:0",
            "tt1:1:4294967295",
            "tt1:1:4294967296",
            "tt1:1:07",
            "kitsu:7:12",
            "https://a.example/x:y",
            "a:",
            "",
        ];
        for id in ids {
            let videos = with(&[id]);
            let again: WatchedVideos = serde_json::from_str(&text(&videos)).unwrap();
            assert_eq!(again, videos, "{id}");
            for other in ids {
                assert_eq!(again.contains(other), other == id, "{id} and {other}");
            }
        }
    }

    #[test]
    fn the_same_as_a_simple_set() {
        let mut videos = WatchedVideos::default();
        let mut simple = BTreeSet::new();
        let mut random = 7_u32;
        for _ in 0..4000 {
            random = random.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            let number = (random >> 16) % 30;
            let is_watched = random >> 30 != 0;
            videos.set(&format!("tt1:1:{number}"), is_watched);
            if is_watched {
                simple.insert(number);
            } else {
                simple.remove(&number);
            }
            for number in 0..31 {
                assert_eq!(
                    videos.contains(&format!("tt1:1:{number}")),
                    simple.contains(&number)
                );
            }
            let runs = videos.runs.get("tt1:1:").cloned().unwrap_or_default();
            assert!(runs.windows(2).all(|two| two[0].1 + 1 < two[1].0));
        }
    }

    #[test]
    fn what_a_file_says_is_read_with_care() {
        let videos: WatchedVideos = serde_json::from_str(
            r#"[["tt1:1:",3,9],["tt1:1:",1,4],["tt1:2:",9,3],["tt1:3",1,2],["tt1:4:",0,4294967295],["tt1:1:",11,12],"tt1:1:10"]"#,
        )
        .unwrap();
        assert_eq!(
            text(&videos),
            r#"[["tt1:1:",1,12],["tt1:4:",0,4294967295]]"#
        );
        assert!(videos.contains("tt1:4:77") && !videos.contains("tt1:2:3"));
    }
}
