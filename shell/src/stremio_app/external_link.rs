//! Links that leave the app open in the browser of the person. A site that the app does not know is named first,
//! because the text of a link comes from addons and can say anything.

use crate::stremio_app::{dialog, stremio_server::engine::with_key, texts::text};
use std::{
    env,
    sync::atomic::{AtomicBool, Ordering},
    thread,
};
use url::Url;

/// Links to these open at once: the places to watch, and the ones that the buttons of the app itself lead to.
const KNOWN_SITES: [&str; 19] = [
    "amazon.com",
    "disneyplus.com",
    "facebook.com",
    "hbomax.com",
    "imdb.com",
    "letterboxd.com",
    "mdblist.com",
    "netflix.com",
    "reddit.com",
    "rottentomatoes.com",
    "strem.io",
    "stremio.com",
    "stremio.zendesk.com",
    "themoviedb.org",
    "trakt.tv",
    "twitch.tv",
    "twitter.com",
    "x.com",
    "youtube.com",
];
const SCHEMES: [&str; 7] = ["http", "https", "ftp", "ipfs", "mailto", "rtp", "rtps"];
const MAX_SHOWN: usize = 300;

#[derive(Debug, PartialEq)]
enum Link {
    Known(Url),
    Unknown(Url),
    Refused,
}

/// Returns at once: the question waits on a thread of its own.
pub fn open(address: &str) {
    match check(address) {
        Link::Known(url) => launch(&url),
        Link::Unknown(url) => ask(url),
        Link::Refused => {}
    }
}

/// Opens the page with the licence of everything inside the app. `setup/licenses.js` writes it beside the program.
pub fn open_licenses() {
    let page = env::current_exe().map(|program| program.with_file_name("licenses.html"));
    if let Err(error) = page.and_then(open::that_detached) {
        eprintln!("Cannot open the page of the licences: {error}");
    }
}

fn check(address: &str) -> Link {
    match Url::parse(address) {
        Ok(url) if !SCHEMES.contains(&url.scheme()) => Link::Refused,
        Ok(url) if url.scheme() == "https" && url.host_str().is_some_and(is_known) => {
            Link::Known(url)
        }
        Ok(url) => Link::Unknown(url),
        Err(_) => Link::Refused,
    }
}

fn is_known(host: &str) -> bool {
    KNOWN_SITES.iter().any(|site| {
        host.strip_suffix(site)
            .is_some_and(|before| before.is_empty() || before.ends_with('.'))
    })
}

fn ask(url: Url) {
    // A page that opens many links gets one question and not a pile of windows.
    static ASKING: AtomicBool = AtomicBool::new(false);
    if ASKING.swap(true, Ordering::Relaxed) {
        return;
    }
    thread::spawn(move || {
        if dialog::agree(&question(&url)) {
            launch(&url);
        }
        ASKING.store(false, Ordering::Relaxed);
    });
}

fn question(url: &Url) -> String {
    let mut shown: String = url.as_str().chars().take(MAX_SHOWN).collect();
    if shown.len() < url.as_str().len() {
        shown.push('…');
    }
    let question = text(
        "This link leaves the app. Open it in your browser?",
        "هذا الرابط يفتح خارج التطبيق. هل تريد فتحه في المتصفح؟",
    );
    format!("{question}\n\n{shown}")
}

fn launch(url: &Url) {
    if let Err(error) = open::that_detached(&*with_key(url.as_str())) {
        eprintln!("Cannot open a link in the browser: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(address: &str) -> Url {
        Url::parse(address).unwrap()
    }

    #[test]
    fn opens_the_known_sites_at_once() {
        for address in [
            "https://www.imdb.com/title/tt1254207/",
            "https://imdb.com/title/tt1254207/",
            "https://m.youtube.com/watch?v=1",
        ] {
            assert_eq!(check(address), Link::Known(url(address)));
        }
    }

    #[test]
    fn asks_about_every_other_site() {
        for address in [
            "https://example.com/page?a=1",
            "https://notimdb.com/",
            "https://imdb.com.example.com/",
            "https://example.com/?https://imdb.com",
            // Somebody on the way could change what comes without encryption.
            "http://imdb.com/",
            "mailto:somebody@example.com",
        ] {
            assert_eq!(check(address), Link::Unknown(url(address)));
        }
    }

    #[test]
    fn never_hands_windows_anything_that_is_not_a_link() {
        for address in [
            "not a link",
            "file:///C:/Windows/System32/calc.exe",
            "file://server/share/subtitle.srt",
            r"C:\Users\Test User\subtitle.srt",
            "C:/Users/Test User/legenda ção.srt",
            "data:text/plain,hello",
            "javascript:alert(1)",
            "ms-settings:privacy",
            "search-ms:query=x",
        ] {
            assert_eq!(check(address), Link::Refused, "{address}");
        }
    }

    #[test]
    fn shows_only_the_start_of_a_very_long_link() {
        let long = url(&format!("https://example.com/{}", "a".repeat(2000)));
        let question = question(&long);
        assert!(question.contains("https://example.com/aaa"));
        assert!(question.ends_with('…') && question.chars().count() < MAX_SHOWN + 100);
    }
}
