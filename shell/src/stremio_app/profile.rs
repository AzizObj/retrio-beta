//! The folder of the web view. The login, the places where the person stopped and the choices in the web UI are in
//! it, so it belongs to the person and not to the program.

use crate::stremio_app::{folders, local_webui};
use sha2::{Digest, Sha256};
use std::{
    env, fs, io,
    path::{Path, PathBuf},
};

const FOLDER: &str = "WebView2";
/// Which build of the web UI the folder has seen.
const BUILD_FILE: &str = "webui-build.txt";

/// Nothing leaves the folder where WebView2 puts it by itself: beside the program.
pub fn folder() -> Option<PathBuf> {
    // A build for development must never touch the login of the person.
    if cfg!(debug_assertions) {
        return None;
    }
    let folder = folders::data()?.join(FOLDER);
    if let Err(error) = bring(&beside_the_program()?, &folder) {
        // Most likely the web view of the last run is still closing. The next start tries again.
        eprintln!("Cannot move the data of the web view: {error}");
        return None;
    }
    if let Err(error) = forget_old_code(&folder) {
        eprintln!("Cannot clear the code of the last version: {error}");
    }
    Some(folder)
}

fn beside_the_program() -> Option<PathBuf> {
    let mut name = env::current_exe().ok()?.into_os_string();
    name.push(".WebView2");
    Some(name.into())
}

/// Older versions kept the folder beside the program. It moves once.
fn bring(old: &Path, new: &Path) -> io::Result<()> {
    if new.exists() || !old.is_dir() {
        return Ok(());
    }
    if let Some(parent) = new.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::rename(old, new)
}

/// The web view keeps the web UI compiled, and never deletes what an older build left there.
fn forget_old_code(folder: &Path) -> io::Result<()> {
    let Some(webui) = local_webui::folder() else {
        return Ok(());
    };
    let build = format!("{:x}", Sha256::digest(fs::read(webui.join("index.html"))?));
    let seen = folder.join(BUILD_FILE);
    if fs::read_to_string(&seen).is_ok_and(|seen| seen == build) {
        return Ok(());
    }
    let code = folder.join("EBWebView").join("Default").join("Code Cache");
    if code.exists() {
        folders::discard(&code)?;
    }
    folders::save(&seen, build)
}

#[cfg(test)]
mod tests {
    use super::bring;
    use std::{env, fs};

    #[test]
    fn moves_the_login_once_and_never_over_a_newer_one() {
        let parent = env::temp_dir().join(format!("profile-{}", uuid::Uuid::new_v4()));
        let (old, new) = (parent.join("old"), parent.join("data").join("new"));
        bring(&old, &new).unwrap();
        assert!(!new.exists());

        fs::create_dir_all(&old).unwrap();
        fs::write(old.join("login"), "first").unwrap();
        bring(&old, &new).unwrap();
        assert!(!old.exists());

        fs::create_dir_all(&old).unwrap();
        fs::write(old.join("login"), "second").unwrap();
        bring(&old, &new).unwrap();
        assert_eq!(fs::read_to_string(new.join("login")).unwrap(), "first");
        fs::remove_dir_all(parent).unwrap();
    }
}
