//! Saves and restores the window's size, position, and show state.

use super::folders;
use flume::{Receiver, Sender};
use serde::{Deserialize, Serialize};
use std::{fs, io, mem::size_of, path::PathBuf, sync::OnceLock, thread, time::Duration};
use winapi::{
    shared::windef::{HWND, POINT, RECT},
    um::winuser::{
        GetWindowPlacement, SW_SHOWMAXIMIZED, SW_SHOWMINIMIZED, SW_SHOWNORMAL, WINDOWPLACEMENT,
    },
};

const FILE_NAME: &str = "window-state.json";
/// How long the end of the app waits for the last place of the window.
const PATIENCE: Duration = Duration::from_secs(2);
const NORMAL: u32 = SW_SHOWNORMAL as u32;
const MINIMIZED: u32 = SW_SHOWMINIMIZED as u32;
const MAXIMIZED: u32 = SW_SHOWMAXIMIZED as u32;

#[derive(Deserialize, Serialize)]
#[serde(remote = "POINT")]
struct Point {
    x: i32,
    y: i32,
}

#[derive(Deserialize, Serialize)]
#[serde(remote = "RECT")]
struct Rect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

#[derive(Deserialize, Serialize)]
pub struct WindowSettings {
    show_cmd: u32,
    #[serde(with = "Point")]
    min_position: POINT,
    #[serde(with = "Point")]
    max_position: POINT,
    #[serde(with = "Rect")]
    normal_position: RECT,
}

impl WindowSettings {
    pub fn load() -> Option<Self> {
        let path = folders::settings()?.join(FILE_NAME);
        match fs::read(path) {
            Ok(contents) => serde_json::from_slice(&contents)
                .map_err(|error| eprintln!("Could not parse window settings: {error}"))
                .ok(),
            Err(error) if error.kind() == io::ErrorKind::NotFound => None,
            Err(error) => {
                eprintln!("Could not read window settings: {error}");
                None
            }
        }
    }

    pub fn save(window: HWND) -> io::Result<()> {
        let Some(settings) = read_window(window) else {
            return Ok(());
        };
        let folder = folders::settings()
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "No settings folder"))?;
        let contents = serde_json::to_vec(&settings)?;
        WRITER
            .get_or_init(|| Writer::new(folder.join(FILE_NAME)))
            .save(contents);
        Ok(())
    }

    pub fn to_window_placement(&self) -> WINDOWPLACEMENT {
        WINDOWPLACEMENT {
            length: size_of::<WINDOWPLACEMENT>() as u32,
            flags: 0,
            showCmd: if empty(&self.normal_position) {
                NORMAL
            } else {
                self.show_cmd
            },
            ptMinPosition: self.min_position,
            ptMaxPosition: self.max_position,
            rcNormalPosition: self.normal_position,
        }
    }

    fn from_window(placement: WINDOWPLACEMENT) -> Option<Self> {
        if placement.showCmd == MINIMIZED || empty(&placement.rcNormalPosition) {
            return None;
        }
        Some(Self {
            show_cmd: if placement.showCmd == MAXIMIZED {
                MAXIMIZED
            } else {
                NORMAL
            },
            min_position: placement.ptMinPosition,
            max_position: placement.ptMaxPosition,
            normal_position: placement.rcNormalPosition,
        })
    }
}

static WRITER: OnceLock<Writer> = OnceLock::new();

enum Work {
    Save(Vec<u8>),
    Tell(Sender<()>),
}

/// Writes on a thread of its own. The settings can be on a disk that sleeps or on the network of an office, and the window
/// must not stand still for that.
struct Writer(Sender<Work>);

impl Writer {
    fn new(file: PathBuf) -> Self {
        let (sender, work) = flume::unbounded();
        thread::spawn(move || write_all(&work, &file));
        Self(sender)
    }

    fn save(&self, contents: Vec<u8>) {
        self.0.send(Work::Save(contents)).ok();
    }

    /// Whether everything is written by then.
    fn finish(&self, patience: Duration) -> bool {
        let (done, all_done) = flume::bounded(1);
        self.0.send(Work::Tell(done)).is_ok() && all_done.recv_timeout(patience).is_ok()
    }
}

fn write_all(work: &Receiver<Work>, file: &std::path::Path) {
    while let Ok(first) = work.recv() {
        // Only the last place counts, and a slow disk gets no others to write.
        let mut last = None;
        let mut waiting = Vec::new();
        for work in std::iter::once(first).chain(work.try_iter()) {
            match work {
                Work::Save(contents) => last = Some(contents),
                Work::Tell(done) => waiting.push(done),
            }
        }
        if let Some(Err(error)) = last.map(|contents| folders::save(file, contents)) {
            eprintln!("Could not save the window placement: {error}");
        }
        for done in waiting {
            done.send(()).ok();
        }
    }
}

/// Lets the last place of the window reach the disk before the app ends.
pub fn finish() {
    if WRITER.get().is_some_and(|writer| !writer.finish(PATIENCE)) {
        eprintln!("The place of the window was not saved in time");
    }
}

fn read_window(window: HWND) -> Option<WindowSettings> {
    let mut placement: WINDOWPLACEMENT = unsafe { std::mem::zeroed() };
    placement.length = size_of::<WINDOWPLACEMENT>() as u32;
    if unsafe { GetWindowPlacement(window, &mut placement) } == 0 {
        return None;
    }
    WindowSettings::from_window(placement)
}

fn empty(rect: &RECT) -> bool {
    rect.right <= rect.left || rect.bottom <= rect.top
}

#[cfg(test)]
mod tests {
    use super::*;

    const JSON: &str = concat!(
        r#"{"show_cmd":3,"min_position":{"x":-1,"y":0},"max_position":{"x":0,"y":-1},"#,
        r#""normal_position":{"left":-30,"top":-40,"right":100,"bottom":200}}"#,
    );

    fn settings() -> WindowSettings {
        serde_json::from_str(JSON).unwrap()
    }

    #[test]
    fn round_trips_existing_json() {
        assert_eq!(serde_json::to_string(&settings()).unwrap(), JSON);
        assert!(serde_json::from_str::<WindowSettings>(&JSON.replace(":3,", ":-1,")).is_err());
        let placement = settings().to_window_placement();
        assert_eq!(placement.length as usize, size_of::<WINDOWPLACEMENT>());
        assert_eq!(placement.flags, 0);
        assert_eq!(placement.showCmd, MAXIMIZED);
        assert_eq!(placement.ptMinPosition.x, -1);
        assert_eq!(placement.ptMaxPosition.y, -1);
        assert_eq!(placement.rcNormalPosition.left, -30);
    }

    #[test]
    fn empty_rectangles_restore_normal_and_are_not_saved() {
        for (width, height) in [(0, 10), (10, 0), (-1, 10), (10, -1)] {
            let mut settings = settings();
            let rect = &mut settings.normal_position;
            rect.right = rect.left + width;
            rect.bottom = rect.top + height;
            let placement = settings.to_window_placement();
            assert_eq!(placement.showCmd, NORMAL);
            assert!(WindowSettings::from_window(placement).is_none());
        }
    }

    #[test]
    fn only_a_maximized_window_is_saved_as_one() {
        // Also when it is hidden beside the clock, where the app is often closed.
        let mut placement = settings().to_window_placement();
        let maximized = WindowSettings::from_window(placement).unwrap();
        assert_eq!(maximized.show_cmd, MAXIMIZED);

        // A borderless full-screen window has normal placement.
        placement.showCmd = NORMAL;
        let full_screen = WindowSettings::from_window(placement).unwrap();
        assert_eq!(full_screen.show_cmd, NORMAL);

        placement.showCmd = MINIMIZED;
        assert!(WindowSettings::from_window(placement).is_none());
    }

    #[test]
    fn the_last_place_is_there_when_the_app_ends() {
        let folder = std::env::temp_dir().join(format!("window-{}", uuid::Uuid::new_v4()));
        let file = folder.join(FILE_NAME);
        let writer = Writer::new(file.clone());
        for number in 0..20 {
            writer.save(format!("{number}").into_bytes());
        }
        assert!(writer.finish(Duration::from_secs(10)));
        assert_eq!(fs::read_to_string(&file).unwrap(), "19");
        fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn unavailable_window_is_a_no_op() {
        WindowSettings::save(std::ptr::null_mut()).unwrap();
    }
}
