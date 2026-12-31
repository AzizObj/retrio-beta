//! Tries the whole way with real videos. Nothing here runs with the other tests.
//!
//! `INTRO_URLS` are the addresses of episodes of one show, in order, and `SYNC_TOOLS` is the folder of ffmpeg:
//! `INTRO_URLS=http://a,http://b cargo test --release intro::lab -- --ignored --nocapture`

use super::*;
use std::time::Instant;

#[test]
#[ignore]
fn episodes() {
    let mpv = Mpv::with_initializer(|options| {
        options.set_property("vo", "null")?;
        options.set_property("ao", "null")
    });
    let mpv = Arc::new(mpv.unwrap());
    let (responses, answers) = flume::unbounded();
    let worker = Worker::new(Arc::clone(&mpv), Memory::for_test("lab"), responses);
    for url in std::env::var("INTRO_URLS").unwrap().split(',') {
        println!("{url}");
        mpv.command("loadfile", &[url]).unwrap();
        let request = Request {
            playback: 1,
            show: "show".to_owned(),
            season: "1".to_owned(),
            episode: url.to_owned(),
        };
        let mut job = Some(worker.start(request, url.to_owned()));
        for _ in 0..30 {
            let started = Instant::now();
            job = job.and_then(|mut job| {
                let goes_on = worker.check(&mut job);
                worker.remember(&mut job);
                goes_on.then_some(job)
            });
            let time = started.elapsed();
            for answer in answers.drain() {
                println!("  {time:.1?} {answer}");
            }
            if job.is_none() {
                println!("  done {time:.1?}");
                break;
            }
            thread::sleep(CHECK);
        }
    }
}
