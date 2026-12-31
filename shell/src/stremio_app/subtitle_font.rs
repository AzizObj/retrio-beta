//! Keeps the subtitle font chosen in the web UI in a folder that mpv reads fonts from.

use crate::stremio_app::folders;
use anyhow::{bail, Context};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use std::{
    fs,
    path::{Path, PathBuf},
};

/// mpv's own default for `sub-font`.
const DEFAULT_FONT: &str = "sans-serif";
const MAX_FONT_SIZE: usize = 50 * 1024 * 1024;

#[derive(Deserialize)]
pub struct SubtitleFont {
    id: String,
    name: String,
    data: String,
}

fn folder() -> Option<PathBuf> {
    Some(folders::data()?.join("subtitle-fonts"))
}

/// Returns the values for mpv's `sub-fonts-dir` and `sub-font`. Without a font both go back to the default.
pub fn select(params: Option<&serde_json::Value>) -> anyhow::Result<(String, String)> {
    let font = match params {
        None | Some(serde_json::Value::Null) => None,
        Some(params) => Some(SubtitleFont::deserialize(params)?),
    };
    store(&folder().context("no local data folder")?, font)
}

fn store(folder: &Path, font: Option<SubtitleFont>) -> anyhow::Result<(String, String)> {
    let Some(font) = font else {
        return Ok((String::new(), DEFAULT_FONT.to_owned()));
    };
    // The id becomes a folder name, so nothing that could leave the folder is accepted.
    if font.id.is_empty()
        || !font
            .id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        bail!("invalid font id");
    }
    if font.name.trim().is_empty() || font.name.contains('\0') {
        bail!("invalid font name");
    }
    let data = STANDARD.decode(&font.data)?;
    let is_font = [&b"\0\x01\0\0"[..], b"OTTO", b"true"]
        .iter()
        .any(|signature| data.starts_with(signature));
    if !is_font || data.len() > MAX_FONT_SIZE {
        bail!("not a supported font");
    }

    // Every font has its own folder: mpv loads a whole folder, and only again when its path changes.
    let font_folder = folder.join(&font.id);
    fs::create_dir_all(&font_folder)?;
    for entry in fs::read_dir(folder)?.flatten() {
        if entry.file_name() != font.id.as_str() {
            let path = entry.path();
            if path.is_dir() {
                fs::remove_dir_all(path).ok();
            } else {
                fs::remove_file(path).ok();
            }
        }
    }
    let path = font_folder.join("font.ttf");
    if fs::metadata(&path).map_or(true, |file| file.len() != data.len() as u64) {
        fs::write(path, data)?;
    }
    Ok((font_folder.to_string_lossy().into_owned(), font.name))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn font(id: &str, data: &[u8]) -> Option<SubtitleFont> {
        Some(SubtitleFont {
            id: id.to_owned(),
            name: "Test Font".to_owned(),
            data: STANDARD.encode(data),
        })
    }

    #[test]
    fn keeps_only_the_selected_font() {
        let folder = std::env::temp_dir().join(format!("subtitle-font-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("custom-old.ttf"), b"OTTO0").unwrap();
        for (id, data) in [("custom-a", b"OTTO1"), ("custom-b", b"OTTO2")] {
            let (font_folder, name) = store(&folder, font(id, data)).unwrap();
            assert_eq!(Path::new(&font_folder), folder.join(id));
            assert_eq!(name, "Test Font");
            assert_eq!(fs::read(folder.join(id).join("font.ttf")).unwrap(), data);
        }
        let files: Vec<_> = fs::read_dir(&folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(files, ["custom-b"]);
        assert_eq!(
            store(&folder, None).unwrap(),
            (String::new(), DEFAULT_FONT.to_owned())
        );
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn rejects_unsafe_ids_and_other_files() {
        let folder = std::env::temp_dir().join("subtitle-font-never-created");
        assert!(store(&folder, font("../evil", b"OTTO")).is_err());
        assert!(store(&folder, font("", b"OTTO")).is_err());
        assert!(store(&folder, font("custom-a", b"MZ")).is_err());
        assert!(!folder.exists());
    }
}
