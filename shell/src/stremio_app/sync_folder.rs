//! The folder where the devices of one person meet. The program of their cloud carries it from one to the other.
//! Only the person chooses it, in a window of Windows, and the web UI never writes anywhere but to its own file there.

use crate::stremio_app::folders;
use anyhow::{bail, Context};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File},
    io::Read,
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};
use uuid::Uuid;

/// Next to whatever else the person keeps in their cloud.
const NAME: &str = "Retrio";
const ENDING: &str = "retrio";
/// The file of yesterday, for whoever wants something back.
const OLD_ENDING: &str = "old";
const OLD_AGE: Duration = Duration::from_secs(24 * 60 * 60);
/// A stranger's files must not fill the memory.
const MAX_FILES: usize = 32;
const MAX_SIZE: u64 = 16 * 1024 * 1024;

#[derive(Serialize, Debug, PartialEq)]
pub struct DeviceFile {
    pub device: String,
    pub text: String,
}

#[derive(Deserialize)]
pub struct SaveRequest {
    pub device: String,
    pub text: String,
}

/// The folder that the person chose, also when it is not there now.
pub fn chosen() -> Option<PathBuf> {
    let text = fs::read_to_string(choice()?).ok()?;
    let folder = PathBuf::from(text.trim());
    folder.is_absolute().then_some(folder)
}

/// A folder of our own inside the one that was picked, unless it is ours already.
pub fn choose(picked: &Path) -> anyhow::Result<PathBuf> {
    let folder = if picked.ends_with(NAME) {
        picked.to_owned()
    } else {
        picked.join(NAME)
    };
    fs::create_dir_all(&folder)?;
    let text = folder.to_str().context("a name that is no text")?;
    folders::save(&choice().context("no folder for the settings")?, text)?;
    Ok(folder)
}

/// The files stay. The other devices still use them.
pub fn leave() -> anyhow::Result<()> {
    match choice() {
        Some(path) if path.exists() => Ok(fs::remove_file(path)?),
        _ => Ok(()),
    }
}

/// What every device wrote. An error when the folder is not there, so nobody takes that for an empty one.
pub fn read(folder: &Path) -> anyhow::Result<Vec<DeviceFile>> {
    let mut files = Vec::new();
    for path in fs::read_dir(folder)?.flatten().map(|entry| entry.path()) {
        let Some(device) = device_of(&path) else {
            continue;
        };
        if files.len() == MAX_FILES {
            bail!("too many files");
        }
        let mut text = String::new();
        File::open(&path)?
            .take(MAX_SIZE + 1)
            .read_to_string(&mut text)?;
        if text.len() as u64 > MAX_SIZE {
            bail!("a file is too big");
        }
        files.push(DeviceFile { device, text });
    }
    Ok(files)
}

pub fn save(folder: &Path, SaveRequest { device, text }: &SaveRequest) -> anyhow::Result<()> {
    let device = Uuid::parse_str(device).context("this is no device")?;
    if text.len() as u64 > MAX_SIZE {
        bail!("too big");
    }
    // Never makes the folder again: when the cloud is not there, the file would lie where nobody looks.
    if !folder.is_dir() {
        bail!("the folder is not there");
    }
    let path = folder.join(format!("{device}.{ENDING}"));
    keep_old(&path)?;
    Ok(folders::save(&path, text)?)
}

fn choice() -> Option<PathBuf> {
    Some(folders::settings()?.join("sync-folder.txt"))
}

/// The cloud makes copies with longer names when it is in doubt. They are nobody's.
fn device_of(path: &Path) -> Option<String> {
    let name = path.file_stem()?.to_str()?;
    let is_ours = path.extension()? == ENDING && path.is_file();
    let device = Uuid::parse_str(name).ok()?.to_string();
    (is_ours && device == name).then_some(device)
}

fn keep_old(path: &Path) -> anyhow::Result<()> {
    if !path.exists() {
        return Ok(());
    }
    let old = path.with_extension(OLD_ENDING);
    let age = fs::metadata(&old)
        .and_then(|old| old.modified())
        .ok()
        .map(|time| SystemTime::now().duration_since(time).unwrap_or_default());
    if age.is_none_or(|age| age > OLD_AGE) {
        // Not a copy: that would keep the time of the first one.
        fs::write(&old, fs::read(path)?)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    struct Folder(PathBuf);

    impl Folder {
        fn new() -> Self {
            let folder = env::temp_dir().join(format!("sync-{}", Uuid::new_v4()));
            fs::create_dir_all(&folder).unwrap();
            Self(folder)
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).ok();
        }
    }

    fn request(device: &str, text: &str) -> SaveRequest {
        SaveRequest {
            device: device.to_owned(),
            text: text.to_owned(),
        }
    }

    #[test]
    fn reads_what_the_devices_wrote_and_nothing_else() {
        let folder = Folder::new();
        let device = Uuid::new_v4().to_string();
        save(&folder.0, &request(&device, "one")).unwrap();
        fs::write(folder.0.join("notes.txt"), "mine").unwrap();
        fs::write(folder.0.join(format!("{device} (1).{ENDING}")), "copy").unwrap();
        fs::create_dir(folder.0.join(format!("{}.{ENDING}", Uuid::new_v4()))).unwrap();
        let text = "one".to_owned();
        assert_eq!(read(&folder.0).unwrap(), [DeviceFile { device, text }]);
    }

    #[test]
    fn never_leaves_the_folder() {
        let folder = Folder::new();
        for name in ["../other", "..\\other", "C:\\other", "", "one"] {
            assert!(save(&folder.0, &request(name, "one")).is_err());
        }
        assert_eq!(fs::read_dir(&folder.0).unwrap().count(), 0);
    }

    #[test]
    fn a_folder_that_is_away_is_an_error_and_is_not_made_again() {
        let folder = Folder::new();
        let away = folder.0.join("away");
        assert!(read(&away).is_err());
        assert!(save(&away, &request(&Uuid::new_v4().to_string(), "one")).is_err());
        assert!(!away.exists());
    }

    #[test]
    fn keeps_the_file_of_yesterday() {
        let folder = Folder::new();
        let device = Uuid::new_v4().to_string();
        let old = folder.0.join(format!("{device}.{OLD_ENDING}"));
        save(&folder.0, &request(&device, "one")).unwrap();
        assert!(!old.exists());
        save(&folder.0, &request(&device, "two")).unwrap();
        save(&folder.0, &request(&device, "three")).unwrap();
        assert_eq!(fs::read_to_string(&old).unwrap(), "one");
        assert_eq!(read(&folder.0).unwrap()[0].text, "three");
    }
}
