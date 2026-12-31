//! Stores the user's choice of an mpv settings file.

use super::folders;
use std::fs::{self, File};
use std::io::{self, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

/// The choice of this person, as text for the page and for mpv.
pub fn chosen_text() -> Option<String> {
    here()?.chosen()?.into_os_string().into_string().ok()
}

pub fn choose(path: &str) -> io::Result<()> {
    here().ok_or(ErrorKind::NotFound)?.choose(path)
}

fn here() -> Option<PlayerFile> {
    Some(PlayerFile::at(folders::settings()?.join("mpv-config.txt")))
}

/// The longest path of Windows, when every letter takes three bytes.
const MAX_CHOICE_BYTES: usize = 96 * 1024;
static NEXT_TEMP: AtomicUsize = AtomicUsize::new(0);

pub struct PlayerFile {
    place: PathBuf,
}

impl PlayerFile {
    pub fn at(place: PathBuf) -> Self {
        Self { place }
    }

    pub fn chosen(&self) -> Option<PathBuf> {
        let file = File::open(&self.place).ok()?;
        let mut text = String::new();
        file.take(MAX_CHOICE_BYTES as u64 + 1)
            .read_to_string(&mut text)
            .ok()?;
        if text.len() > MAX_CHOICE_BYTES {
            return None;
        }

        // A name may end with a space of some kind, so only the end of a line is taken off.
        let path = Path::new(text.trim_end_matches(['\r', '\n']));
        path.is_file().then(|| path.to_path_buf())
    }

    pub fn choose(&self, path: &str) -> io::Result<()> {
        if path.is_empty() {
            return self.forget();
        }
        if !Path::new(path).is_absolute() {
            return Err(io::Error::new(
                ErrorKind::InvalidInput,
                "expected an absolute path",
            ));
        }
        if path.len() > MAX_CHOICE_BYTES {
            return Err(io::Error::new(
                ErrorKind::InvalidInput,
                "the path is too long",
            ));
        }

        // The old choice still works, so a file that is gone does not take its place.
        if !Path::new(path).is_file() {
            return Err(ErrorKind::NotFound.into());
        }
        if let Some(folder) = self.place.parent() {
            fs::create_dir_all(folder)?;
        }

        let (temp, mut file) = self.open_temp()?;
        let written = file
            .write_all(path.as_bytes())
            .and_then(|()| file.sync_all());
        drop(file);
        let result = written.and_then(|()| fs::rename(&temp, &self.place));
        if result.is_err() {
            let _ = fs::remove_file(&temp);
        }
        result
    }

    fn forget(&self) -> io::Result<()> {
        match fs::remove_file(&self.place) {
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
            result => result,
        }
    }

    fn open_temp(&self) -> io::Result<(PathBuf, File)> {
        let name = self
            .place
            .file_name()
            .ok_or_else(|| io::Error::new(ErrorKind::InvalidInput, "choice needs a file name"))?;

        loop {
            let id = NEXT_TEMP.fetch_add(1, Ordering::Relaxed);
            let mut temp_name = name.to_os_string();
            temp_name.push(format!(".{}-{id}.tmp", std::process::id()));
            let temp = self.place.with_file_name(temp_name);
            match File::create_new(&temp) {
                Ok(file) => return Ok((temp, file)),
                Err(error) if error.kind() == ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(error),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    static NEXT_DIR: AtomicUsize = AtomicUsize::new(0);

    struct TestDir(PathBuf);

    impl TestDir {
        fn new() -> Self {
            let id = NEXT_DIR.fetch_add(1, Ordering::Relaxed);
            let name = format!("shell-clean-4-player-file-{}-{id}", std::process::id());
            let path = std::env::temp_dir().join(name);
            fs::create_dir(&path).expect("create test folder");
            Self(path)
        }

        fn choice(&self) -> PlayerFile {
            PlayerFile::at(self.0.join("choice.txt"))
        }

        fn settings(&self, name: &str) -> PathBuf {
            let path = self.0.join(name);
            fs::write(&path, "").expect("create settings file");
            path
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn nothing_chosen() {
        let dir = TestDir::new();
        assert_eq!(dir.choice().chosen(), None);
    }

    #[test]
    fn reads_arabic_and_spaces() {
        let dir = TestDir::new();
        let path = dir.settings("إعدادات المشغل.conf");
        let choice = dir.choice();
        choice
            .choose(path.to_str().expect("UTF-8 path"))
            .expect("choose settings");
        assert_eq!(choice.chosen(), Some(path));
    }

    #[test]
    fn forgets_choice() {
        let dir = TestDir::new();
        let path = dir.settings("mpv.conf");
        let choice = dir.choice();
        choice
            .choose(path.to_str().expect("UTF-8 path"))
            .expect("choose settings");
        choice.choose("").expect("forget settings");
        assert_eq!(choice.chosen(), None);
        choice.choose("").expect("forget again");
    }

    #[test]
    fn ignores_deleted_file() {
        let dir = TestDir::new();
        let path = dir.settings("mpv.conf");
        let choice = dir.choice();
        choice
            .choose(path.to_str().expect("UTF-8 path"))
            .expect("choose settings");
        fs::remove_file(&path).expect("delete settings");
        assert_eq!(choice.chosen(), None);
    }

    #[test]
    fn refuses_relative_path() {
        let dir = TestDir::new();
        let choice = dir.choice();
        let error = choice
            .choose("mpv.conf")
            .expect_err("relative path must fail");
        assert_eq!(error.kind(), ErrorKind::InvalidInput);
        assert_eq!(choice.chosen(), None);
    }

    #[test]
    fn takes_off_the_end_of_a_line_only() {
        let dir = TestDir::new();
        let choice = dir.choice();
        // Windows takes a common space off the end of a name, and keeps this one.
        for name in ["mpv.conf", "mpv.conf\u{a0}"] {
            let path = dir.settings(name);
            let text = format!("{}\r\n", path.display());
            fs::write(&choice.place, text).expect("write a line");
            assert_eq!(choice.chosen(), Some(path));
        }
    }

    #[test]
    fn file_that_is_gone_keeps_the_old_choice() {
        let dir = TestDir::new();
        let old = dir.settings("old.conf");
        let choice = dir.choice();
        choice
            .choose(old.to_str().expect("UTF-8 path"))
            .expect("choose old settings");
        let gone = dir.0.join("gone.conf");
        let error = choice
            .choose(gone.to_str().expect("UTF-8 path"))
            .expect_err("a file that is gone must fail");
        assert_eq!(error.kind(), ErrorKind::NotFound);
        assert_eq!(choice.chosen(), Some(old));
    }

    #[test]
    fn makes_its_folder() {
        let dir = TestDir::new();
        let path = dir.settings("mpv.conf");
        let choice = PlayerFile::at(dir.0.join("new").join("choice.txt"));
        choice
            .choose(path.to_str().expect("UTF-8 path"))
            .expect("choose settings");
        assert_eq!(choice.chosen(), Some(path));
    }

    #[test]
    fn ignores_blank_and_invalid_text() {
        let dir = TestDir::new();
        let choice = dir.choice();
        for text in [b"".as_slice(), b"   ", b"\xff"] {
            fs::write(&choice.place, text).expect("write invalid choice");
            assert_eq!(choice.chosen(), None);
        }
    }

    #[test]
    fn refuses_a_choice_that_is_too_long() {
        let dir = TestDir::new();
        let path = dir.settings("mpv.conf");
        let choice = dir.choice();
        let mut text = path.to_str().expect("UTF-8 path").as_bytes().to_vec();
        text.resize(MAX_CHOICE_BYTES, b'\n');
        fs::write(&choice.place, &text).expect("write the longest choice");
        assert_eq!(choice.chosen(), Some(path));

        text.push(b'\n');
        fs::write(&choice.place, &text).expect("write oversized choice");
        assert_eq!(choice.chosen(), None);
    }

    #[test]
    fn replaces_choice() {
        let dir = TestDir::new();
        let old = dir.settings("old.conf");
        let new = dir.settings("new.conf");
        let choice = dir.choice();
        choice
            .choose(old.to_str().expect("UTF-8 path"))
            .expect("choose old settings");
        choice
            .choose(new.to_str().expect("UTF-8 path"))
            .expect("choose new settings");
        assert_eq!(choice.chosen(), Some(new));
    }

    #[test]
    fn removes_temp_after_failed_rename() {
        let dir = TestDir::new();
        let path = dir.settings("mpv.conf");
        let choice = dir.choice();
        fs::create_dir(&choice.place).expect("block replacement with a folder");
        choice
            .choose(path.to_str().expect("UTF-8 path"))
            .expect_err("rename must fail");
        let entries = fs::read_dir(&dir.0).expect("read test folder");
        assert_eq!(entries.count(), 2);
        assert!(choice.place.is_dir());
    }

    #[cfg(windows)]
    #[test]
    fn unwritable_folder_keeps_choice() {
        use std::process::Command;

        let dir = TestDir::new();
        let old = dir.settings("old.conf");
        let new = dir.settings("new.conf");
        let choice = dir.choice();
        choice
            .choose(old.to_str().expect("UTF-8 path"))
            .expect("choose old settings");
        let new = new.to_str().expect("UTF-8 path");

        // The Windows read-only attribute does not prevent creating files in a folder.
        let deny = Command::new("icacls.exe")
            .arg(&dir.0)
            .args(["/deny", "*S-1-1-0:(WD)"])
            .output()
            .expect("deny file creation");
        assert!(
            deny.status.success(),
            "{}",
            String::from_utf8_lossy(&deny.stderr)
        );
        let result = choice.choose(new);
        let restore = Command::new("icacls.exe")
            .arg(&dir.0)
            .args(["/remove:d", "*S-1-1-0"])
            .output()
            .expect("restore folder permissions");

        assert!(
            restore.status.success(),
            "{}",
            String::from_utf8_lossy(&restore.stderr)
        );
        assert_eq!(
            result.expect_err("write must fail").kind(),
            ErrorKind::PermissionDenied
        );
        assert_eq!(choice.chosen(), Some(old));
    }
}
