use crate::stremio_app::folders;
use flume::{Receiver, Sender};
use std::{fs, io, path::PathBuf, thread, time::Duration};

// The slider sends many values while it moves. Only the one it stops at is written.
const SETTLE_TIME: Duration = Duration::from_millis(300);

fn stored_volume() -> Option<PathBuf> {
    Some(folders::settings()?.join("volume.txt"))
}

// The same range as the slider of the player.
fn parse(text: &str) -> Option<f64> {
    let volume = text.trim().parse::<f64>().ok()?;
    (0.0..=200.0).contains(&volume).then_some(volume)
}

pub fn load() -> Option<f64> {
    parse(&fs::read_to_string(stored_volume()?).ok()?)
}

fn store(volume: f64) -> io::Result<()> {
    let file = stored_volume().ok_or(io::ErrorKind::NotFound)?;
    folders::save(&file, volume.to_string())
}

fn save_settled(volumes: &Receiver<f64>, mut save: impl FnMut(f64)) {
    while let Ok(mut volume) = volumes.recv() {
        while let Ok(newer) = volumes.recv_timeout(SETTLE_TIME) {
            volume = newer;
        }
        save(volume);
    }
}

// Writes on a thread of its own, so the player never waits for the disk.
pub fn start_saving() -> Sender<f64> {
    let (sender, receiver) = flume::unbounded();
    thread::spawn(move || {
        save_settled(&receiver, |volume| {
            if let Err(error) = store(volume) {
                eprintln!("cannot save the volume: {error}");
            }
        });
    });
    sender
}

#[cfg(test)]
mod tests {
    use super::{parse, save_settled};

    #[test]
    fn reads_the_whole_range_of_the_slider() {
        assert_eq!(parse("0"), Some(0.0));
        assert_eq!(parse("150\r\n"), Some(150.0));
        assert_eq!(parse("200"), Some(200.0));
    }

    #[test]
    fn ignores_a_file_that_makes_no_sense() {
        for text in ["", "loud", "-1", "200.1", "NaN", "inf"] {
            assert_eq!(parse(text), None, "{text}");
        }
    }

    #[test]
    fn saves_only_the_value_where_the_slider_stops() {
        let (sender, receiver) = flume::unbounded();
        for volume in [100.0, 120.0, 150.0] {
            sender.send(volume).unwrap();
        }
        drop(sender);

        let mut saved = Vec::new();
        save_settled(&receiver, |volume| saved.push(volume));
        assert_eq!(saved, [150.0]);
    }
}
