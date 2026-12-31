//! Validates media addresses and hands them to Windows players.

use super::{dialog, folders, stremio_server::engine, texts};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    env,
    ffi::OsString,
    fs, iter,
    os::windows::{ffi::OsStringExt, process::CommandExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
};
use url::Url;
use winapi::um::{
    sysinfoapi::GetSystemDirectoryW,
    winbase::{CREATE_BREAKAWAY_FROM_JOB, CREATE_NO_WINDOW},
};
use winreg::{
    enums::{HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE},
    RegKey, HKEY,
};

const PLAYLIST_PREFIX: &str = "data:application/octet-stream;charset=utf-8;base64,";
const PLAYLIST_HEADER: &str = "#EXTM3U\n#EXTINF:0\n";
const APP_PATH: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\vlc.exe";
const VLC_COMMAND: &str = r"Applications\vlc.exe\shell\open\command";
const INVALID_INPUT: &str = "Invalid external player request";

#[derive(Debug, PartialEq, Eq)]
enum Request {
    Vlc(String),
    Playlist(String),
}

pub fn play(input: &str) -> Result<(), &'static str> {
    match parse(input)? {
        Request::Vlc(address) => play_in_vlc(&engine::with_key(&address)),
        Request::Playlist(address) => play_playlist(&engine::with_key(&address)),
    }
}

fn parse(input: &str) -> Result<Request, &'static str> {
    if let Some((scheme, address)) = input.split_once("://") {
        if scheme.eq_ignore_ascii_case("vlc") {
            return film_address(address).map(Request::Vlc).ok_or(INVALID_INPUT);
        }
    }

    let encoded = input.strip_prefix(PLAYLIST_PREFIX).ok_or(INVALID_INPUT)?;
    let decoded = STANDARD.decode(encoded).map_err(|_| INVALID_INPUT)?;
    let playlist = std::str::from_utf8(&decoded).map_err(|_| INVALID_INPUT)?;
    let mut lines = playlist.lines();
    match (lines.next(), lines.next(), lines.next(), lines.next()) {
        (Some("#EXTM3U"), Some("#EXTINF:0"), Some(address), None) => film_address(address)
            .map(Request::Playlist)
            .ok_or(INVALID_INPUT),
        _ => Err(INVALID_INPUT),
    }
}

/// The address in letters that every player reads: a name in Arabic in it becomes percent signs.
fn film_address(address: &str) -> Option<String> {
    let (scheme, rest) = address.split_once("://")?;
    let is_web = scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https");
    let is_whole = !rest.starts_with(['/', '?', '#'])
        && !address.contains(|c: char| c.is_whitespace() || c.is_control() || c == '\\');
    let url = (is_web && is_whole).then(|| Url::parse(address).ok())??;
    url.has_host().then(|| url.into())
}

fn registry_value(root: HKEY, key: &str) -> Option<String> {
    RegKey::predef(root)
        .open_subkey(key)
        .ok()?
        .get_value("")
        .ok()
}

fn program_from_command(command: &str) -> Option<&str> {
    let command = command.trim_start();
    if let Some(quoted) = command.strip_prefix('"') {
        let (program, _) = quoted.split_once('"')?;
        (!program.is_empty()).then_some(program)
    } else {
        command.split_ascii_whitespace().next()
    }
}

fn app_path(value: &str) -> Option<PathBuf> {
    let value = value.trim();
    let path = match value.strip_prefix('"') {
        Some(quoted) => quoted.strip_suffix('"')?,
        None => value,
    };
    (!path.is_empty()).then(|| PathBuf::from(path))
}

fn vlc_candidates() -> impl Iterator<Item = PathBuf> {
    IntoIterator::into_iter([HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE])
        .filter_map(|root| app_path(&registry_value(root, APP_PATH)?))
        .chain(
            iter::once_with(|| {
                let command = registry_value(HKEY_CLASSES_ROOT, VLC_COMMAND)?;
                program_from_command(&command).map(PathBuf::from)
            })
            .flatten(),
        )
        .chain(
            IntoIterator::into_iter(["ProgramFiles", "ProgramFiles(x86)"])
                .filter_map(env::var_os)
                .filter(|folder| !folder.is_empty())
                .map(|folder| PathBuf::from(folder).join(r"VideoLAN\VLC\vlc.exe")),
        )
        .chain(iter::once(PathBuf::from("vlc.exe")))
}

fn play_in_vlc(address: &str) -> Result<(), &'static str> {
    for program in vlc_candidates() {
        if Command::new(program)
            .args(["--", address])
            .creation_flags(CREATE_BREAKAWAY_FROM_JOB)
            .spawn()
            .is_ok()
        {
            return Ok(());
        }
    }
    if let Err(error) = thread::Builder::new().spawn(|| {
        let message = texts::text(
            "{name} was not found on this computer. Install it and try again.",
            "لم يُعثر على {name} في هذا الجهاز. ثبّته ثم حاول مرة أخرى.",
        )
        .replace("{name}", "VLC");
        dialog::error(None, &message);
    }) {
        eprintln!("Could not start the VLC error dialog: {error}");
    }
    Err("VLC was not found")
}

fn play_playlist(address: &str) -> Result<(), &'static str> {
    let path = folders::temporary("playlist.m3u");
    fs::write(&path, format!("{PLAYLIST_HEADER}{address}\n"))
        .map_err(|_| "Could not write the playlist")?;
    open_playlist(&path)
}

fn open_playlist(path: &Path) -> Result<(), &'static str> {
    const ERROR: &str = "Could not open the playlist";
    let mut directory = [0; 260];
    let len =
        unsafe { GetSystemDirectoryW(directory.as_mut_ptr(), directory.len() as u32) } as usize;
    if len == 0 || len >= directory.len() {
        return Err(ERROR);
    }
    let cmd = PathBuf::from(OsString::from_wide(&directory[..len])).join("cmd.exe");
    // Delayed expansion keeps the path out of cmd's command and operator parsing.
    // Nobody waits for it: without a program for these lists Windows asks the person for one.
    Command::new(cmd)
        .args(["/D", "/V:ON", "/C"])
        .raw_arg(r#"start "" /B "!RETRIO_PLAYLIST_PATH!""#)
        .env("RETRIO_PLAYLIST_PATH", path)
        .creation_flags(CREATE_NO_WINDOW | CREATE_BREAKAWAY_FROM_JOB)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(drop)
        .map_err(|_| ERROR)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn playlist(contents: &str) -> String {
        format!("{PLAYLIST_PREFIX}{}", STANDARD.encode(contents))
    }

    #[test]
    fn takes_vlc_and_playlist() {
        let address = "https://example.com/a.mkv?x=y";
        assert_eq!(
            parse("vlc://HTTPS://example.com/فيلم.mkv"),
            Ok(Request::Vlc(
                "https://example.com/%D9%81%D9%8A%D9%84%D9%85.mkv".to_owned()
            ))
        );
        assert_eq!(
            parse(&format!("VlC://{address}")),
            Ok(Request::Vlc(address.to_owned()))
        );
        for line_break in ["\n", "\r\n"] {
            let contents = ["#EXTM3U", "#EXTINF:0", address, ""].join(line_break);
            assert_eq!(
                parse(&playlist(&contents)),
                Ok(Request::Playlist(address.to_owned()))
            );
        }
        assert_eq!(
            parse(&playlist(&format!("{PLAYLIST_HEADER}{address}"))),
            Ok(Request::Playlist(address.to_owned()))
        );
    }

    #[test]
    fn rejects_invalid_vlc_forms() {
        for input in [
            "",
            "calc",
            "file:///C:/Windows/System32/calc.exe",
            "mpv://https://example.com/a.mkv",
            "vlc://file:///C:/x.exe",
            "vlc://https://example.com/a.mkv\n--script=x",
            "vlc://javascript:alert(1)",
            "vlc://https://",
            "vlc://https:example.com",
            "vlc://https:///example.com",
            "vlc://http://example.com/a b",
        ] {
            assert_eq!(parse(input), Err(INVALID_INPUT), "{}", input);
        }
    }

    #[test]
    fn rejects_invalid_playlists() {
        for contents in [
            "#EXTM3U\n#EXTINF:0\nfile:///C:/x.exe",
            "#EXTM3U\n#EXTINF:0\nhttps://example.com/a\nhttps://example.com/b",
            "#EXTM3U\n#EXTINF:-1\nhttps://example.com/a",
            "#EXTM3U\n#EXTINF:0\nhttps://example.com/a\n\n",
        ] {
            assert_eq!(parse(&playlist(contents)), Err(INVALID_INPUT));
        }
        assert_eq!(
            parse(&format!("{PLAYLIST_PREFIX}not base64!")),
            Err(INVALID_INPUT)
        );
        assert_eq!(parse(&format!("{PLAYLIST_PREFIX}/w==")), Err(INVALID_INPUT));
    }

    #[test]
    fn reads_registry_paths_and_commands() {
        let quoted_path = r"C:\Program Files\VideoLAN\VLC\vlc.exe";
        let unquoted_path = r"C:\Apps\VLC\vlc.exe";
        assert_eq!(
            program_from_command(&format!(r#""{quoted_path}" "%1""#)),
            Some(quoted_path)
        );
        assert_eq!(
            program_from_command(&format!(r#"{unquoted_path} "%1""#)),
            Some(unquoted_path)
        );
        assert_eq!(program_from_command(""), None);
        assert_eq!(program_from_command("\"unfinished"), None);
        assert_eq!(
            app_path(&format!(r#""{quoted_path}""#)),
            Some(PathBuf::from(quoted_path))
        );
        assert_eq!(app_path(quoted_path), Some(PathBuf::from(quoted_path)));
    }
}
