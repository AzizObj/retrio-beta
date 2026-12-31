//! Keeps heard parts so the same video is not read twice.

use super::talk::Voices;
use crate::stremio_app::folders;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    time::SystemTime,
};

/// What an older one saved can be the sound of another file.
const VERSION: u32 = 3;
const MOST_FILES: usize = 300;

#[derive(Serialize, Deserialize)]
struct Saved {
    version: u32,
    file: String,
    audio_track: usize,
    parts: Vec<Part>,
}

#[derive(Serialize, Deserialize)]
struct Part {
    start: f64,
    scores: String,
}

pub(super) struct Heard {
    folder: PathBuf,
}

impl Heard {
    pub fn new() -> Option<Self> {
        Some(Self {
            folder: folders::settings()?.join("subtitle-sync"),
        })
    }

    /// Nothing when the video was never heard. A broken file only means listening again.
    pub fn load(&self, file: &str, audio_track: usize) -> Vec<Voices> {
        let saved = || {
            let saved: Saved =
                serde_json::from_slice(&fs::read(self.path(file, audio_track)).ok()?).ok()?;
            if saved.version != VERSION || saved.file != file || saved.audio_track != audio_track {
                return None;
            }
            saved
                .parts
                .into_iter()
                .map(|part| {
                    let bytes = STANDARD.decode(part.scores).ok()?;
                    Some(Voices {
                        start: part.start,
                        scores: bytes
                            .into_iter()
                            .map(|score| score as f32 / 255.0)
                            .collect(),
                    })
                })
                .collect()
        };
        saved().unwrap_or_default()
    }

    pub fn save(&self, file: &str, audio_track: usize, voices: &[Voices]) {
        let saved = Saved {
            version: VERSION,
            file: file.to_owned(),
            audio_track,
            parts: voices
                .iter()
                .map(|part| Part {
                    start: part.start,
                    scores: STANDARD.encode(
                        part.scores
                            .iter()
                            .map(|score| (score.clamp(0.0, 1.0) * 255.0).round() as u8)
                            .collect::<Vec<_>>(),
                    ),
                })
                .collect(),
        };
        let result = (|| -> anyhow::Result<()> {
            folders::save(&self.path(file, audio_track), serde_json::to_vec(&saved)?)?;
            forget_oldest(&self.folder)
        })();
        if let Err(error) = result {
            eprintln!("Cannot save subtitle sync cache: {error}");
        }
    }

    fn path(&self, file: &str, audio_track: usize) -> PathBuf {
        let key = format!("{file}\n{audio_track}");
        let name: String = Sha256::digest(key.as_bytes())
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
    for (_, file) in files.iter().skip(MOST_FILES) {
        fs::remove_file(file)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packs_scores_and_checks_identity() {
        let folder = std::env::temp_dir().join(format!("subtitle-sync-{}", std::process::id()));
        fs::remove_dir_all(&folder).ok();
        let memory = Heard {
            folder: folder.clone(),
        };
        let voices = vec![Voices {
            start: 12.5,
            scores: vec![0.0, 0.2, 0.5, 1.0],
        }];
        memory.save("movie", 2, &voices);
        let loaded = memory.load("movie", 2);
        for (a, b) in voices[0].scores.iter().zip(&loaded[0].scores) {
            assert!((*a - *b).abs() <= 1.0 / 255.0);
        }
        assert!(memory.load("other", 2).is_empty());
        assert!(memory.load("movie", 3).is_empty());
        fs::remove_dir_all(folder).ok();
    }
}
