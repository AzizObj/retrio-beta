//! What the app remembers about the sound of a show. It never leaves this computer.

use super::{matching, print::UNKNOWN};
use crate::stremio_app::folders;
use anyhow::Context;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{de::Error, Deserialize, Deserializer, Serialize, Serializer};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    time::SystemTime,
};

const MOST_SHOWS: usize = 300;
const MOST_EPISODES: usize = 3;
const MOST_THEMES: usize = 6;

/// How a part of an episode sounds.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Recording {
    /// The season of a theme, or the name of an episode.
    pub name: String,
    #[serde(serialize_with = "pack", deserialize_with = "unpack")]
    pub print: Vec<u32>,
}

impl Recording {
    pub fn new(name: &str, print: Vec<u32>) -> Self {
        Self {
            name: name.to_owned(),
            print,
        }
    }

    fn known(&self) -> usize {
        self.print.iter().filter(|step| **step != UNKNOWN).count()
    }
}

/// What the starts or the ends of the episodes sound like. The newest ones come first.
#[derive(Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Side {
    themes: Vec<Recording>,
    episodes: Vec<Recording>,
}

impl Side {
    pub fn themes(&self) -> &[Recording] {
        &self.themes
    }

    /// The other episodes.
    pub fn episodes_besides<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a Recording> {
        self.episodes.iter().filter(move |known| known.name != name)
    }

    /// Every theme is there once. The new one is better than one that is a piece of it.
    pub fn add_theme(&mut self, theme: Recording) {
        self.themes.retain(|known| {
            let shared = matching::longest(&theme.print, &known.print);
            shared.is_none_or(|shared| shared.second.len() * 5 < known.print.len() * 3)
        });
        self.themes.insert(0, theme);
        self.themes.truncate(MOST_THEMES);
    }

    /// Somebody can open an episode again and leave it at once.
    pub fn add_episode(&mut self, episode: Recording) {
        let before = self
            .episodes
            .iter()
            .position(|known| known.name == episode.name);
        let before = before.map(|at| self.episodes.remove(at));
        let best = match before {
            Some(before) if before.known() > episode.known() => before,
            _ => episode,
        };
        self.episodes.insert(0, best);
        self.episodes.truncate(MOST_EPISODES);
    }
}

#[derive(Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Show {
    /// The files of the versions before have only this one.
    #[serde(flatten)]
    pub start: Side,
    #[serde(default)]
    pub end: Side,
}

pub struct Memory {
    folder: PathBuf,
}

impl Memory {
    pub fn new() -> anyhow::Result<Self> {
        let settings = folders::settings().context("no folder for settings")?;
        Ok(Self {
            folder: settings.join("intros"),
        })
    }

    pub fn load(&self, show: &str) -> Show {
        fs::read(self.file(show))
            .ok()
            .and_then(|data| serde_json::from_slice(&data).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, id: &str, show: &Show) -> anyhow::Result<()> {
        folders::save(&self.file(id), serde_json::to_vec(show)?)?;
        forget_oldest(&self.folder)
    }

    /// The ids come from addons, so they are not safe as names of files.
    fn file(&self, show: &str) -> PathBuf {
        let name: String = Sha256::digest(show.as_bytes())
            .iter()
            .take(12)
            .map(|byte| format!("{byte:02x}"))
            .collect();
        self.folder.join(name + ".json")
    }
}

fn forget_oldest(folder: &Path) -> anyhow::Result<()> {
    let mut files: Vec<(SystemTime, PathBuf)> = fs::read_dir(folder)?
        .flatten()
        .filter_map(|file| Some((file.metadata().ok()?.modified().ok()?, file.path())))
        .collect();
    files.sort_by(|a, b| b.cmp(a));
    for (_, file) in files.iter().skip(MOST_SHOWS) {
        fs::remove_file(file)?;
    }
    Ok(())
}

fn pack<S: Serializer>(print: &[u32], output: S) -> Result<S::Ok, S::Error> {
    let bytes: Vec<u8> = print.iter().flat_map(|step| step.to_le_bytes()).collect();
    output.serialize_str(&STANDARD.encode(bytes))
}

fn unpack<'de, D: Deserializer<'de>>(input: D) -> Result<Vec<u32>, D::Error> {
    let bytes = STANDARD
        .decode(String::deserialize(input)?)
        .map_err(D::Error::custom)?;
    let steps = bytes.as_chunks().0.iter();
    Ok(steps.map(|step| u32::from_le_bytes(*step)).collect())
}

#[cfg(test)]
mod tests {
    use super::{
        super::print::{print, tests::music},
        *,
    };

    impl Memory {
        pub fn for_test(name: &str) -> Self {
            let folder = std::env::temp_dir().join(format!("intros-{name}-{}", std::process::id()));
            fs::remove_dir_all(&folder).ok();
            Self { folder }
        }
    }

    impl Drop for Memory {
        fn drop(&mut self) {
            // Only the folders of the tests.
            if self.folder.starts_with(std::env::temp_dir()) {
                fs::remove_dir_all(&self.folder).ok();
            }
        }
    }

    #[test]
    fn keeps_a_show_on_the_disk() {
        let memory = Memory::for_test("keep");
        let mut show = Show::default();
        show.start
            .add_theme(Recording::new("1", vec![1, 0, u32::MAX]));
        show.start
            .add_episode(Recording::new("tt1:1:1", vec![1, 0, 2]));
        show.end.add_episode(Recording::new("tt1:1:1", vec![3]));
        memory.save("kitsu:1/..\\x", &show).unwrap();
        assert_eq!(memory.load("kitsu:1/..\\x"), show);
        assert_eq!(memory.load("another"), Show::default());
    }

    #[test]
    fn reads_what_the_versions_before_kept() {
        let before = r#"{"themes":[{"name":"2","print":"AQAAAA=="}],"episodes":[]}"#;
        let show: Show = serde_json::from_str(before).unwrap();
        assert_eq!(show.start.themes(), [Recording::new("2", vec![1])]);
        assert_eq!(show.end, Side::default());
    }

    #[test]
    fn keeps_only_the_newest_episodes_and_never_one_twice() {
        let mut side = Side::default();
        for name in ["a", "b", "c", "a", "d"] {
            side.add_episode(Recording::new(name, vec![1]));
        }
        let names: Vec<&str> = side.episodes_besides("a").map(|e| &*e.name).collect();
        assert_eq!(names, ["d", "c"]);
    }

    #[test]
    fn an_episode_that_is_opened_again_for_a_moment_keeps_what_was_heard() {
        let mut side = Side::default();
        side.add_episode(Recording::new("a", vec![1, 2, 3]));
        side.add_episode(Recording::new("a", vec![1, UNKNOWN, UNKNOWN]));
        let kept: Vec<_> = side.episodes_besides("b").collect();
        assert_eq!(kept, [&Recording::new("a", vec![1, 2, 3])]);
    }

    #[test]
    fn the_whole_theme_replaces_a_piece_of_it() {
        let whole = print(&music(1, 40.0));
        let mut side = Side::default();
        side.add_theme(Recording::new("1", whole[100..300].to_vec()));
        side.add_theme(Recording::new("1", print(&music(2, 20.0))));
        side.add_theme(Recording::new("1", whole.clone()));
        assert_eq!(side.themes().len(), 2);
        assert_eq!(side.themes()[0].print, whole);
    }
}
