//! Runs the ffmpeg programs that come with the app. They never get in the way of the player.

use anyhow::Context;
use std::{
    env,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
};
use winapi::um::winbase::{BELOW_NORMAL_PRIORITY_CLASS, CREATE_NO_WINDOW};

/// Stops the program when it is not needed any more.
pub struct Running(pub Child);

impl Drop for Running {
    fn drop(&mut self) {
        self.0.kill().ok();
        self.0.wait().ok();
    }
}

/// The folder of the programs.
pub fn folder() -> anyhow::Result<PathBuf> {
    #[cfg(test)]
    if let Ok(folder) = env::var("SYNC_TOOLS") {
        return Ok(folder.into());
    }
    env::current_exe()?
        .parent()
        .map(Path::to_owned)
        .context("no folder of the app")
}

/// The programs that are not there any more. A virus scanner can take one of them away, and films still play then.
pub fn missing() -> Vec<&'static str> {
    folder().map_or_else(|_| Vec::new(), |folder| missing_in(&folder))
}

fn missing_in(folder: &Path) -> Vec<&'static str> {
    ["ffmpeg.exe", "ffprobe.exe"]
        .iter()
        .copied()
        .filter(|name| !folder.join(name).is_file())
        .collect()
}

/// Starts the program and ends it again. Its first start takes much longer than the others, so that one happens before
/// somebody waits for it.
pub fn wake() -> anyhow::Result<()> {
    let mut command = program(&folder()?, "ffmpeg.exe", "pipe");
    command.arg("-version").stdout(Stdio::null()).status()?;
    Ok(())
}

/// `protocols` are the only ways for the program to reach anything.
pub fn program(folder: &Path, name: &str, protocols: &str) -> Command {
    let mut command = Command::new(folder.join(name));
    command
        .creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS)
        .args(["-v", "error", "-protocol_whitelist", protocols])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    command
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn a_program_that_was_taken_away_is_named() {
        let folder = env::temp_dir().join(format!("tools-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&folder).unwrap();
        assert_eq!(missing_in(&folder), ["ffmpeg.exe", "ffprobe.exe"]);
        fs::write(folder.join("ffprobe.exe"), "").unwrap();
        assert_eq!(missing_in(&folder), ["ffmpeg.exe"]);
        fs::write(folder.join("ffmpeg.exe"), "").unwrap();
        assert!(missing_in(&folder).is_empty());
        fs::remove_dir_all(&folder).unwrap();
    }
}
