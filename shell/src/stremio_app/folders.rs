//! Where the app keeps its files. None of them is shared with the official app, which may be installed too.

use std::{
    env, fs, io,
    path::{Path, PathBuf},
    process,
    sync::{
        atomic::{AtomicU64, Ordering},
        OnceLock,
    },
    thread,
};

const NAME: &str = "Retrio";
/// The names that the app had before, the oldest one first. A computer that has a folder with one of them keeps it: the
/// login is in there, and the settings of the streaming server hold the full path of its cache.
const OLD_DATA: [&str; 2] = ["My Stremio", "Stremio Noir"];
const OLD_SETTINGS: [&str; 1] = ["Stremio Noir"];

/// The choices of the person, and what the app learned from the videos.
pub fn settings() -> Option<&'static Path> {
    static FOLDER: OnceLock<Option<PathBuf>> = OnceLock::new();
    let folder = FOLDER.get_or_init(|| Some(inside(&dirs::config_dir()?, &OLD_SETTINGS)));
    folder.as_deref()
}

/// Everything that is big or can be made again.
pub fn data() -> Option<&'static Path> {
    static FOLDER: OnceLock<Option<PathBuf>> = OnceLock::new();
    let folder = FOLDER.get_or_init(|| Some(inside(&dirs::data_local_dir()?, &OLD_DATA)));
    folder.as_deref()
}

/// Whether this computer had the app before it got its name.
pub fn have_an_old_name() -> bool {
    data().is_some_and(is_old)
}

fn is_old(data: &Path) -> bool {
    !data.ends_with(NAME)
}

fn inside(parent: &Path, old_names: &[&str]) -> PathBuf {
    old_names
        .iter()
        .map(|name| parent.join(name))
        .find(|folder| folder.is_dir())
        .unwrap_or_else(|| parent.join(NAME))
}

/// A file that is needed for a moment. What a crash leaves behind goes away at the next start.
pub fn temporary(name: &str) -> PathBuf {
    static NUMBER: AtomicU64 = AtomicU64::new(0);
    let folder = temporary_folder();
    fs::create_dir_all(&folder).ok();
    let number = NUMBER.fetch_add(1, Ordering::Relaxed);
    folder.join(format!("{}-{number}-{name}", process::id()))
}

fn temporary_folder() -> PathBuf {
    data().map_or_else(|| env::temp_dir().join(NAME), |data| data.join("temp"))
}

/// Deletes what the last run left behind. Only one copy of the app runs, so nothing there is still in use.
pub fn clear_temporary() {
    let Ok(left) = fs::read_dir(temporary_folder()) else {
        return;
    };
    let left: Vec<PathBuf> = left.flatten().map(|entry| entry.path()).collect();
    if !left.is_empty() {
        thread::spawn(move || left.iter().for_each(|path| delete(path)));
    }
}

/// Deletes a big folder without making anybody wait for it.
pub fn discard(folder: &Path) -> io::Result<()> {
    let discarded = temporary("discarded");
    fs::rename(folder, &discarded)?;
    thread::spawn(move || delete(&discarded));
    Ok(())
}

fn delete(path: &Path) {
    let deleted = if path.is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    };
    if let Err(error) = deleted {
        eprintln!("Cannot delete a temporary file: {error}");
    }
}

/// Writes a file as a whole: after a crash in the middle, the old one is still there.
pub fn save(path: &Path, contents: impl AsRef<[u8]>) -> io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let mut unfinished = path.as_os_str().to_owned();
    unfinished.push(".new");
    fs::write(&unfinished, contents)?;
    fs::rename(unfinished, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(PathBuf);

    impl Folder {
        fn new() -> Self {
            let folder = env::temp_dir().join(format!("folders-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&folder).unwrap();
            Self(folder)
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).ok();
        }
    }

    #[test]
    fn has_the_name_of_the_app_on_a_new_computer() {
        let parent = Folder::new();
        fs::create_dir(parent.0.join("Stremio")).unwrap();
        assert_eq!(inside(&parent.0, &OLD_DATA), parent.0.join("Retrio"));
        assert_eq!(inside(&parent.0, &OLD_SETTINGS), parent.0.join("Retrio"));
        assert!(!is_old(&inside(&parent.0, &OLD_DATA)));
    }

    #[test]
    fn keeps_the_folder_that_a_computer_has() {
        let parent = Folder::new();
        let expect = |name| assert_eq!(inside(&parent.0, &OLD_DATA), parent.0.join(name));
        fs::create_dir(parent.0.join("Retrio")).unwrap();
        fs::create_dir(parent.0.join("Stremio Noir")).unwrap();
        expect("Stremio Noir");
        assert_eq!(
            inside(&parent.0, &OLD_SETTINGS),
            parent.0.join("Stremio Noir")
        );
        fs::create_dir(parent.0.join("My Stremio")).unwrap();
        expect("My Stremio");
    }

    #[test]
    fn replaces_a_file_and_leaves_nothing_beside_it() {
        let folder = Folder::new();
        let path = folder.0.join("new").join("volume.txt");
        save(&path, "100").unwrap();
        save(&path, "150").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "150");
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
    }
}
