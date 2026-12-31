//! Tries the hidden player with a real source. Nothing here runs with the other tests.
//!
//! `SEEK_VIDEO` is the address of a video. `SEEK_STATS`, if set, is an address that answers what the source sent
//! since the last time. `SEEK_PLACES` are the seconds to look at, the first of them opens the video:
//! `SEEK_VIDEO=http://… cargo test --release seek_preview::lab -- --ignored --nocapture`

use super::hidden_player::HiddenPlayer;
use std::time::Instant;

const PLACES: &str = "37,151,263,90,200,12,240,120";

fn stats() -> String {
    let Ok(address) = std::env::var("SEEK_STATS") else {
        return String::new();
    };
    let output = std::process::Command::new("curl")
        .args(["-s", &address])
        .output()
        .unwrap();
    String::from_utf8_lossy(&output.stdout).into_owned()
}

#[test]
#[ignore]
fn takes_pictures_and_gives_way() {
    let url = std::env::var("SEEK_VIDEO").unwrap();
    stats();
    let places = std::env::var("SEEK_PLACES").unwrap_or_else(|_| PLACES.to_owned());
    let places: Vec<f64> = places.split(',').map(|one| one.parse().unwrap()).collect();
    let start = Instant::now();
    let mut player = HiddenPlayer::open(&url, places[0]).unwrap();
    println!("open {}ms {}", start.elapsed().as_millis(), stats());
    for &time in &places {
        let start = Instant::now();
        let bytes = player.picture(time, || false).unwrap().unwrap();
        assert_eq!(&bytes[..2], &[0xff, 0xd8]);
        std::fs::write(
            std::env::temp_dir().join(format!("seek-lab-{time}.jpg")),
            &bytes,
        )
        .unwrap();
        println!(
            "{time:>5} {:>5}ms {:>6} bytes {}",
            start.elapsed().as_millis(),
            bytes.len(),
            stats()
        );
    }
    // A wish that is given up leaves nothing behind for the next one.
    assert!(player.picture(60.0, || true).unwrap().is_none());
    let start = Instant::now();
    let bytes = player.picture(180.0, || false).unwrap().unwrap();
    println!(
        "after one given up {}ms {} bytes",
        start.elapsed().as_millis(),
        bytes.len()
    );
}
