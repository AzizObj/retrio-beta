//! What went wrong, in a small file that never leaves this computer. Every `eprintln!` of the app ends up here.

use crate::stremio_app::folders;
use std::{
    fmt,
    fs::{self, File, OpenOptions},
    io::{self, Write},
    panic,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock, PoisonError},
};
use winapi::um::{minwinbase::SYSTEMTIME, sysinfoapi::GetLocalTime};

const FILE: &str = "noir.log";
/// The file of the time before this one, so there are never more than two.
const OLD_FILE: &str = "noir.old.log";
const MAX_SIZE: u64 = 1024 * 1024;
const MAX_LINE: usize = 2000;
/// The start of an address, and the same as a request to the streaming server has it.
const ADDRESSES: [&str; 3] = ["://", "%3A%2F%2F", "%3a%2f%2f"];
/// The name of a torrent has at least so many digits.
const TORRENT_NAME: usize = 32;
/// As many lines as somebody can still look through before they send them.
const LAST_LINES: usize = 150;

struct Log {
    file: File,
    size: u64,
    /// The folder of the person, whose name is often their own.
    home: Option<String>,
}

static LOG: OnceLock<Mutex<Log>> = OnceLock::new();

/// Opens the file. Without it the app works the same, and only the console shows the messages.
pub fn start() {
    let Some(folder) = folder() else {
        return;
    };
    match Log::open(&folder) {
        Ok(log) => drop(LOG.set(Mutex::new(log))),
        Err(error) => eprintln!("Cannot keep a log: {error}"),
    }
    let console = panic::take_hook();
    panic::set_hook(Box::new(move |panic| {
        eprintln!("{panic}");
        console(panic);
    }));
    eprintln!("Started version {}", env!("CARGO_PKG_VERSION"));
}

fn folder() -> Option<PathBuf> {
    folders::data().map(|data| data.join("logs"))
}

/// The end of the file, for whoever reports a problem.
pub fn last_lines() -> String {
    let text = folder().and_then(|folder| fs::read(folder.join(FILE)).ok());
    end_of(
        &String::from_utf8_lossy(&text.unwrap_or_default()),
        LAST_LINES,
    )
    .to_owned()
}

fn end_of(text: &str, lines: usize) -> &str {
    let text = text.trim_end();
    let start = text.rmatch_indices('\n').nth(lines - 1);
    &text[start.map_or(0, |(at, _)| at + 1)..]
}

pub fn write(message: fmt::Arguments) {
    let line = clean(&message.to_string());
    writeln!(io::stderr(), "{line}").ok();
    if let Some(log) = LOG.get() {
        let mut log = log.lock().unwrap_or_else(PoisonError::into_inner);
        let line = match &log.home {
            Some(home) => without_home(&line, home),
            None => line,
        };
        log.add(&format!("{} {line}\n", now()));
    }
}

impl Log {
    fn open(folder: &Path) -> io::Result<Self> {
        fs::create_dir_all(folder)?;
        let path = folder.join(FILE);
        if fs::metadata(&path).is_ok_and(|file| file.len() >= MAX_SIZE) {
            fs::rename(&path, folder.join(OLD_FILE))?;
        }
        let file = OpenOptions::new().create(true).append(true).open(&path)?;
        let size = file.metadata()?.len();
        let home = dirs::home_dir().map(|home| home.to_string_lossy().into_owned());
        Ok(Self { file, size, home })
    }

    /// A message that comes again and again must not fill the disk, so a full file takes no more.
    fn add(&mut self, line: &str) {
        if self.size < MAX_SIZE && self.file.write_all(line.as_bytes()).is_ok() {
            self.size += line.len() as u64;
        }
    }
}

/// Rust writes the signs between folders twice when it shows a path for debugging.
fn without_home(line: &str, home: &str) -> String {
    line.replace(&home.replace('\\', "\\\\"), "~")
        .replace(home, "~")
}

fn now() -> String {
    let mut time: SYSTEMTIME = unsafe { std::mem::zeroed() };
    unsafe { GetLocalTime(&mut time) };
    format!(
        "{}-{:02}-{:02} {:02}:{:02}:{:02}.{:03}",
        time.wYear,
        time.wMonth,
        time.wDay,
        time.wHour,
        time.wMinute,
        time.wSecond,
        time.wMilliseconds
    )
}

/// Addresses can hold the keys of paid services and the names of folders, so only the name of the site stays. The name
/// of a torrent tells what somebody watches.
pub fn clean(message: &str) -> String {
    let mut line = String::new();
    let mut rest = message;
    while let Some((at, start)) = first_address(rest) {
        let (before, address) = rest.split_at(at + start.len());
        line.push_str(before);
        let end = address
            .find(|sign: char| sign.is_whitespace() || "\"'<>|".contains(sign))
            .unwrap_or(address.len());
        let (address, after) = address.split_at(end);
        let site = match start {
            "://" => address.find(['/', '?', '#', '\\']).unwrap_or(address.len()),
            // Every sign is written in another way there, so nothing of it stays.
            _ => 0,
        };
        // The name and the password of the person come before this sign.
        line.push_str(address[..site].rsplit('@').next().unwrap_or_default());
        if site < address.len() {
            line.push_str("/…");
        }
        rest = after;
    }
    line.push_str(rest);
    let line = without_torrents(&line);
    match line.char_indices().nth(MAX_LINE) {
        Some((end, _)) => format!("{}…", &line[..end]),
        None => line,
    }
}

fn first_address(message: &str) -> Option<(usize, &'static str)> {
    ADDRESSES
        .iter()
        .filter_map(|start| Some((message.find(start)?, *start)))
        .min()
}

fn without_torrents(line: &str) -> String {
    let is_other = |sign: char| !sign.is_ascii_hexdigit();
    line.split_inclusive(is_other)
        .map(|part| {
            let name = part.trim_end_matches(is_other).len();
            if name < TORRENT_NAME {
                part.to_owned()
            } else {
                format!("…{}", &part[name..])
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shows_only_the_end_of_the_file() {
        assert_eq!(end_of("a\nb\nc\n", 2), "b\nc");
        assert_eq!(end_of("a\nb\n", 2), "a\nb");
        assert_eq!(end_of("a", 2), "a");
        assert_eq!(end_of("", 2), "");
    }

    #[test]
    fn keeps_only_the_site_of_an_address() {
        for (message, line) in [
            (
                "cannot open https://user:pass@example.com:8080/KEY/film.mkv?token=1, sorry",
                "cannot open https://example.com:8080/… sorry",
            ),
            (
                r#"["loadfile","http://127.0.0.1:11470/proxy/d=x","replace"]"#,
                r#"["loadfile","http://127.0.0.1:11470/…","replace"]"#,
            ),
            (
                r"file://C:\Users\Somebody\film.mkv is gone",
                "file://C:/… is gone",
            ),
            ("https://example.com", "https://example.com"),
            ("a://b/c d://e/f", "a://b/… d://e/…"),
            (
                "-> GET /opensubHash?videoUrl=https%3A%2F%2Fexample.com%2FKEY%2Ffilm.mkv&key=1 then",
                "-> GET /opensubHash?videoUrl=https%3A%2F%2F/… then",
            ),
            (
                "from=http%3a%2f%2fa%2fKEY and https://b/KEY",
                "from=http%3a%2f%2f/… and https://b/…",
            ),
            ("no address at all", "no address at all"),
        ] {
            assert_eq!(clean(message), line);
        }
    }

    #[test]
    fn hides_the_name_of_a_torrent() {
        let name = "56e2ffb4f80541423b2eabf97e41dec1da5e6d9d";
        assert_eq!(
            clean(&format!("-> GET /{name}/0 and {name}")),
            "-> GET /…/0 and …"
        );
        assert_eq!(clean("Engine 5.0.29 (cafe)"), "Engine 5.0.29 (cafe)");
    }

    #[test]
    fn hides_the_name_of_the_person() {
        let home = r"C:\Users\Somebody";
        for (line, hidden) in [
            (r"no C:\Users\Somebody\a.conf here", r"no ~\a.conf here"),
            (r#"["C:\\Users\\Somebody\\vlc.exe"]"#, r#"["~\\vlc.exe"]"#),
            (r"D:\Films\a.mkv", r"D:\Films\a.mkv"),
        ] {
            assert_eq!(without_home(line, home), hidden);
        }
    }

    #[test]
    fn cuts_a_line_that_is_too_long() {
        let line = clean(&"ض".repeat(MAX_LINE + 5));
        assert_eq!(line.chars().count(), MAX_LINE + 1);
    }

    #[test]
    fn starts_a_new_file_when_the_last_one_is_full() {
        let folder = std::env::temp_dir().join(format!("log-{}", uuid::Uuid::new_v4()));
        let mut log = Log::open(&folder).unwrap();
        log.add("first\n");
        log.size = MAX_SIZE;
        log.add("one too many\n");
        assert_eq!(fs::read_to_string(folder.join(FILE)).unwrap(), "first\n");
        drop(log);

        fs::write(folder.join(FILE), vec![b'x'; MAX_SIZE as usize]).unwrap();
        Log::open(&folder).unwrap().add("second\n");
        assert_eq!(fs::read_to_string(folder.join(FILE)).unwrap(), "second\n");
        assert_eq!(fs::metadata(folder.join(OLD_FILE)).unwrap().len(), MAX_SIZE);
        fs::remove_dir_all(folder).unwrap();
    }
}
