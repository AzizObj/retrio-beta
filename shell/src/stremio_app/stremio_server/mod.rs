pub mod engine;
mod job;
mod keeper;
mod restarts;
pub use keeper::{ServerEvent, StreamingServer};
pub use restarts::Restarts;

use engine::Engine;
use url::Url;

/// Does the streaming server of the app give this video? Torrents always come from there.
pub fn is_server_address(url: &str) -> bool {
    if let Some(engine) = Engine::last() {
        return engine.own(url).is_some();
    }
    let url = Url::parse(url).ok();
    let host = url.as_ref().and_then(Url::host_str);
    matches!(host, Some("127.0.0.1" | "localhost" | "[::1]"))
}

/// A streaming server has the files of a torrent at `/hash/number`, on whatever port it got.
pub fn is_torrent(url: &str) -> bool {
    let url = Url::parse(url).ok();
    let Some(mut parts) = url.as_ref().and_then(Url::path_segments) else {
        return false;
    };
    let mut next = || parts.next().unwrap_or_default();
    let (hash, file) = (next(), next());
    hash.len() == 40
        && hash.bytes().all(|letter| letter.is_ascii_hexdigit())
        && file.parse::<i32>().is_ok()
}

#[cfg(test)]
mod tests {
    use super::{is_server_address, is_torrent};

    #[test]
    fn knows_the_server_of_the_app() {
        assert!(is_server_address("http://127.0.0.1:11470/abc/0"));
        assert!(!is_server_address("https://example.com/film.mkv"));
    }

    #[test]
    fn knows_a_torrent_of_a_streaming_server() {
        let hash = "0123456789abcdefABCDEF0123456789abcdef01";
        assert!(is_torrent(&format!("http://127.0.0.1:11470/{hash}/0")));
        assert!(is_torrent(&format!("http://localhost:11471/{hash}/3?tr=x")));
        assert!(is_torrent(&format!("https://192.0.2.10:12470/{hash}/-1")));
        assert!(!is_torrent(&format!("https://example.com/{hash}/film.mkv")));
        assert!(!is_torrent(&format!("https://example.com/film/{hash}/0")));
        for other in [
            "link/https%3A%2F%2Fa.example%2Ffilm.mkv/film.mkv",
            "proxy/d=x/film.mkv",
            "abc/0",
            "",
        ] {
            assert!(!is_torrent(&format!("http://127.0.0.1:11470/{other}")));
        }
    }
}
