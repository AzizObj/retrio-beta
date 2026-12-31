//! Our own streaming server, `noir-engine.exe`. It answers only our page and the player. The web view adds a token to the
//! requests of the page, which never sees it. The player and other programs get an address with a key, which opens this
//! address and nothing else.
//!
//! A film behind a link comes through the engine too: the player, the sync and the pictures of the seek bar read the same
//! one, and the engine downloads it once for all of them.

use crate::stremio_app::film_memory;
use hmac::{Hmac, Mac};
use serde::Serialize;
use sha2::Sha256;
use std::{
    borrow::Cow,
    path::Path,
    sync::{Mutex, MutexGuard, OnceLock},
};
use url::{form_urlencoded, Position, Url};
use uuid::Uuid;

/// The engine takes another port when this one is in use.
const PORT: u16 = 11470;
/// An address with a key begins with this and the key in 64 letters.
const KEY: &str = "/noir_key=";
const KEY_LENGTH: usize = 64;
/// The engine gives the film behind a link at `/link/{the link, escaped}/{the name of the file}`.
const LINK: &str = "/link/";
/// Behind the address of a film: somebody only looks at something in it, so the engine doesn't bring much more than that.
const GLANCE: &str = "?glance";
const HELD: &str = "?held";
const HUNGRY: &str = "?hungry";
/// The player cuts longer addresses.
const LONGEST: usize = 4000;
/// These lead to many small files, which lie beside them.
const PLAYLISTS: [&str; 3] = [".m3u8", ".m3u", ".mpd"];

/// What the engine reads from its input when it starts.
#[derive(Serialize)]
pub struct Settings {
    token: String,
    origin: String,
    data: String,
    port: u16,
    memory: u64,
}

impl Settings {
    /// Only `page` may talk to the engine, and it keeps everything in `data`.
    pub fn new(page: &str, data: &Path) -> Option<Self> {
        // It stays the same when the engine starts again, so the player can go on.
        static TOKEN: OnceLock<String> = OnceLock::new();
        let token = || format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let origin = Url::parse(page).ok()?.origin();
        Some(Self {
            token: TOKEN.get_or_init(token).clone(),
            origin: origin.is_tuple().then(|| origin.ascii_serialization())?,
            data: data.to_str()?.to_owned(),
            port: PORT,
            memory: film_memory::kept(),
        })
    }

    pub fn line(&self) -> String {
        format!("{}\n", serde_json::json!(self))
    }
}

/// The engine that runs now, or the last one.
#[derive(Clone)]
pub struct Engine {
    pub address: Url,
    pub origin: String,
    pub token: String,
    runs: bool,
}

impl Engine {
    fn slot() -> MutexGuard<'static, Option<Self>> {
        #[cfg(not(test))]
        static LAST: Mutex<Option<Engine>> = Mutex::new(None);
        // Tests run at the same time, so each of them has its own.
        #[cfg(test)]
        thread_local!(static LAST: &'static Mutex<Option<Engine>> = Box::leak(Box::default()));
        #[cfg(test)]
        return LAST.with(|last| last.lock().unwrap());
        #[cfg(not(test))]
        LAST.lock().unwrap()
    }

    /// Only this one may get the token: when it is gone, another program can take its place.
    pub fn running() -> Option<Self> {
        Self::last().filter(|engine| engine.runs)
    }

    /// Also while it starts again. It keeps its address and its token, and the player asks until it answers.
    pub fn last() -> Option<Self> {
        Self::slot().clone()
    }

    pub fn started(address: &str, settings: &Settings) {
        *Self::slot() = Url::parse(address).ok().map(|address| Self {
            address,
            origin: settings.origin.clone(),
            token: settings.token.clone(),
            runs: true,
        });
    }

    pub fn ended() {
        if let Some(engine) = Self::slot().as_mut() {
            engine.runs = false;
        }
    }

    /// The parsed address, if it is one of the engine.
    pub fn own(&self, address: &str) -> Option<Url> {
        let address = Url::parse(address).ok()?;
        let own = address.origin() == self.address.origin()
            && address.username().is_empty()
            && address.password().is_none();
        own.then_some(address)
    }

    fn unlock(&self, address: &str) -> Option<String> {
        let mut address = self.own(&without_keys(address))?;
        address.set_fragment(None);
        let (server, target) = address
            .as_str()
            .split_at(address[..Position::BeforePath].len());
        let mut key = Hmac::<Sha256>::new_from_slice(self.token.as_bytes()).ok()?;
        key.update(opened(target).as_bytes());
        let key = key.finalize().into_bytes();
        Some(format!("{server}{KEY}{key:x}{target}"))
    }

    /// The player already opened this film behind a link. Give the new request its own key. Only such a film knows a
    /// wish: behind any other address of the engine, what stands after the ? belongs to the film itself.
    fn wish(&self, path: &str, wish: &str) -> Option<String> {
        let mut film = self.own(&without_keys(path))?;
        if !film.path().starts_with(LINK) {
            return None;
        }
        film.set_query(wish.strip_prefix('?'));
        self.unlock(film.as_str())
    }

    /// Where the engine gives the film behind a link. `wish` tells it what the film is for.
    fn film(&self, link: &str, wish: &str) -> Option<String> {
        let link = Url::parse(link).ok()?;
        let name = link.path_segments()?.next_back()?;
        let is_playlist = |end: &&str| name.to_ascii_lowercase().ends_with(*end);
        if !matches!(link.scheme(), "http" | "https")
            || PLAYLISTS.iter().any(|end| is_playlist(&end))
        {
            return None;
        }
        let name = if name.is_empty() { "film" } else { name };
        let escaped: String = form_urlencoded::byte_serialize(link.as_str().as_bytes()).collect();
        let server = &self.address[..Position::BeforePath];
        let film = self.unlock(&format!("{server}{LINK}{escaped}/{name}{wish}"))?;
        (film.len() < LONGEST).then_some(film)
    }
}

/// The link of an address that `Engine::film` made.
fn link_of(address: &str) -> Option<String> {
    let address = Engine::last()?.own(address)?;
    let (escaped, _) = address.path().strip_prefix(LINK)?.split_once('/')?;
    // Everything is escaped in it, so it is one word of a form.
    let (link, _) = form_urlencoded::parse(escaped.as_bytes()).next()?;
    Some(link.into_owned())
}

/// What the key of a target opens. The parts of a playlist lie beside it, so for a proxy this is everything behind the
/// same `/proxy/{options}/`.
fn opened(target: &str) -> &str {
    let options = target
        .strip_prefix("/proxy/")
        .and_then(|rest| rest.find('/'));
    options.map_or(target, |end| &target[..="/proxy/".len() + end])
}

/// An address that the player or another program can open. Only those of our engine change.
pub fn with_key(address: &str) -> Cow<'_, str> {
    let unlocked = Engine::last().and_then(|engine| engine.unlock(address));
    unlocked.map_or(Cow::Borrowed(address), Cow::Owned)
}

/// Where the engine gives a film, when it runs.
pub fn film_of(address: &str) -> Option<String> {
    let engine = Engine::running()?;
    engine.unlock(address).or_else(|| engine.film(address, ""))
}

/// The address where the player opens a film.
pub fn for_player(address: &str) -> Cow<'_, str> {
    through_engine(address, "")
}

/// The address where the app itself looks at something in a film, like the pictures of the seek bar.
pub fn for_reading(address: &str) -> Cow<'_, str> {
    through_engine(address, GLANCE)
}

/// Where the engine gives what it holds of a film behind a link, and nothing else. The link itself is never asked for
/// that. A torrent and a proxy of the engine can't tell what they hold, and would fetch it.
pub fn for_held(address: &str) -> Option<String> {
    let engine = Engine::running()?;
    if engine.own(address).is_some() {
        engine.wish(address, HELD)
    } else {
        engine.film(address, HELD)
    }
}

/// Whether the engine starts again just now. It keeps its address, and whoever needs it comes back.
pub fn is_starting() -> bool {
    Engine::last().is_some_and(|engine| !engine.runs)
}

/// Whether this is an address of our engine. It keeps everybody who reads a film in line for the server of the film.
pub fn is_own(address: &str) -> bool {
    Engine::last().is_some_and(|engine| engine.own(address).is_some())
}

/// The actual path open in the player, which may have bypassed the engine.
pub fn for_hungry(path: &str) -> Option<String> {
    Engine::running()?.wish(path, HUNGRY)
}

fn through_engine<'a>(address: &'a str, wish: &str) -> Cow<'a, str> {
    let engine = Engine::running().filter(|engine| engine.own(address).is_none());
    let film = engine.and_then(|engine| engine.film(address, wish));
    film.map_or_else(|| with_key(address), Cow::Owned)
}

/// An address, or any other text, as the page knows it.
pub fn for_page(text: &str) -> Cow<'_, str> {
    let text = without_keys(text);
    link_of(&text).map_or(text, Cow::Owned)
}

/// Addresses in any text as the engine knows them.
pub fn without_keys(text: &str) -> Cow<'_, str> {
    let mut kept = String::new();
    let mut rest = text;
    while let Some(at) = rest.find(KEY) {
        let (before, after) = rest.split_at(at);
        let key = &after[KEY.len()..];
        let length = key.bytes().take_while(u8::is_ascii_hexdigit).count();
        if length == KEY_LENGTH {
            kept.push_str(before);
            rest = &key[length..];
        } else {
            kept.push_str(before);
            kept.push_str(KEY);
            rest = key;
        }
    }
    if kept.len() + rest.len() == text.len() {
        return Cow::Borrowed(text);
    }
    kept.push_str(rest);
    Cow::Owned(kept)
}

/// Is `path`, the address the player has open, the video that the page calls `url`? The engine can know the same address
/// in another way of writing it.
pub fn is_video(path: &str, url: &str) -> bool {
    let plain = |address: &str| {
        let address = for_page(address);
        let parsed = Url::parse(&address).map(|url| url[..Position::AfterQuery].to_owned());
        parsed.unwrap_or_else(|_| address.into_owned())
    };
    plain(path) == plain(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn engine() -> Engine {
        Engine {
            address: Url::parse("http://127.0.0.1:11470/").unwrap(),
            origin: "https://app.example".to_owned(),
            token: "0123456789abcdef0123456789abcdef".to_owned(),
            runs: true,
        }
    }

    // All tests share this engine, so its address is the one that the others expect.
    #[test]
    fn a_film_opens_with_its_key_while_the_engine_starts_again() {
        let page = "https://app.example/";
        let settings = Settings::new(page, Path::new(r"C:\engine")).unwrap();
        let film = "http://127.0.0.1:11470/film";
        let link = "https://a.example/film.mkv?key=1";
        Engine::started("http://127.0.0.1:11470/", &settings);
        let open = with_key(film).into_owned();
        assert_ne!(open, film);
        assert_eq!(for_player(film), open);
        assert_eq!(for_reading(film), open);
        let looked = for_reading(link).into_owned();
        let read = for_player(link).into_owned();
        assert_eq!(without_keys(&looked), without_keys(&read) + GLANCE);
        let held = for_held(link).unwrap();
        assert_eq!(without_keys(&held), without_keys(&read) + HELD);
        assert!(for_held(&read).as_ref() == Some(&held));
        assert!(for_hungry(link).is_none() && !is_starting());
        // What stands after the ? of a torrent or a proxy belongs to them.
        for other in [
            "http://127.0.0.1:11470/abc/0?tr=udp%3A%2F%2Ft.example",
            "http://127.0.0.1:11470/proxy/d=x/film.mkv?token=1",
        ] {
            assert!(for_held(other).is_none() && for_hungry(&with_key(other)).is_none());
        }
        let hungry = for_hungry(&read).unwrap();
        assert_eq!(without_keys(&hungry), without_keys(&read) + HUNGRY);
        for read in [&looked, &read, &held, &hungry] {
            assert!(read.starts_with("http://127.0.0.1:11470/noir_key="));
            assert_eq!(for_page(read), link);
            assert!(is_video(read, link) && !is_video(read, film));
        }
        assert_eq!(with_key(link), link, "other programs open the link itself");
        Engine::ended();
        assert!(Engine::running().is_none());
        assert!(for_held(link).is_none() && for_hungry(&read).is_none());
        assert!(is_starting() && is_own(&read) && !is_own(link));
        assert_eq!(with_key(film), open);
        // The player knows the film that it has open, and opens the next one without the engine.
        assert!(is_video(&read, link));
        assert_eq!(for_player(link), link);
        assert_eq!(for_reading(link), link);
    }

    #[test]
    fn a_film_behind_a_link_comes_through_the_engine() {
        let film = |link: &str| engine().film(link, "");
        let long = format!("https://a.example/{}.mkv", "a".repeat(LONGEST));
        for link in [
            "https://a.example/live.m3u8?key=1",
            "https://a.example/a/Film.MPD",
            "ftp://a.example/film.mkv",
            "rtsp://a.example/film",
            "file:///C:/film.mkv",
            r"C:\films\film.mkv",
            "film.mkv",
            "",
            &long,
        ] {
            assert_eq!(film(link), None, "{link}");
        }
        for (link, target) in [
            (
                "https://a.example/a%20b/Film%20(1).mkv?key=a+b%2F&x=ف",
                "/link/https%3A%2F%2Fa.example%2Fa%2520b%2FFilm%2520%281%29.mkv%3Fkey%3Da%2Bb%252F%26x%3D%25D9%2581/Film%20(1).mkv",
            ),
            ("http://a.example", "/link/http%3A%2F%2Fa.example%2F/film"),
        ] {
            let film = film(link).unwrap();
            assert_eq!(without_keys(&film), format!("http://127.0.0.1:11470{target}"));
        }
    }

    #[test]
    fn tells_the_engine_everything_in_one_line() {
        let page = "https://retrio.example:9443/index.html#/?a=1";
        let data = Path::new(r"C:\Users\A User\أفلام\noir-engine");
        let settings = Settings::new(page, data).unwrap();
        let line = settings.line();
        assert_eq!(line.find('\n'), Some(line.len() - 1));
        let read: serde_json::Value = serde_json::from_str(&line).unwrap();
        assert_eq!(read["origin"], "https://retrio.example:9443");
        assert_eq!(read["data"], data.to_str().unwrap());
        assert_eq!(read["port"], 11470);
        assert_eq!(read["memory"], film_memory::kept());
        let token = read["token"].as_str().unwrap();
        assert!(token.len() == 64 && token.bytes().all(|byte| byte.is_ascii_hexdigit()));
        assert_eq!(token, Settings::new(page, data).unwrap().token);
        for page in [
            "",
            "about:blank",
            "file:///C:/page.html",
            "data:text/html,a",
        ] {
            assert!(Settings::new(page, data).is_none(), "{}", page);
        }
    }

    #[test]
    fn a_key_opens_one_address() {
        // The engine makes the same keys: internal/noir/gate_test.go has these too.
        let server = "http://127.0.0.1:11470";
        for (target, key) in [
            (
                "/film?a=1",
                "ce761462279bc3f4fbc0a4628400694c43760744c626f18462fd86124581cd0b",
            ),
            (
                "/proxy/d=a/b/c?d=/e",
                "2c645fee45f6ce9e5f6dd8778a1c25138b602baf30b3af89337e0d3774d4f399",
            ),
        ] {
            let address = format!("{server}{target}");
            let unlocked = engine().unlock(&address).unwrap();
            assert_eq!(unlocked, format!("{server}/noir_key={key}{target}"));
            assert_eq!(without_keys(&unlocked), address);
            assert_eq!(engine().unlock(&unlocked), Some(unlocked));
        }
        assert_eq!(opened("/proxy/a/b/c"), "/proxy/a/");
        assert_eq!(opened("/proxy/a?b"), "/proxy/a?b");
        assert_eq!(opened("/abc/0?tr=/proxy/a/b"), "/abc/0?tr=/proxy/a/b");
    }

    #[test]
    fn knows_a_video_however_its_address_is_written() {
        let video = "http://127.0.0.1:11470/proxy/d=a/a film'{1}.mkv?a=ف#t=1";
        let open = engine().unlock(video).unwrap();
        assert_ne!(without_keys(&open), video);
        assert_eq!(engine().unlock(&without_keys(&open)), Some(open));
        assert!(is_video("https://a.example/1#b", "https://a.example/1#b"));
        assert!(is_video(
            "https://a.example/a b",
            "https://a.example/a%20b#c"
        ));
        assert!(!is_video("https://a.example/1?a", "https://a.example/1"));
        assert!(is_video(r"C:\film.mkv", r"C:\film.mkv"));
        assert!(!is_video("", video));
    }

    #[test]
    fn nobody_else_gets_a_key() {
        for foreign in [
            "https://127.0.0.1:11470/film",
            "http://127.0.0.1/film",
            "http://127.0.0.1:11471/film",
            "http://127.0.0.1:114700/film",
            "http://localhost:11470/film",
            "http://127.0.0.1.evil.example:11470/film",
            "http://127.0.0.1:11470@evil.example/film",
            "http://user@127.0.0.1:11470/film",
            "http://:secret@127.0.0.1:11470/film",
            "https://evil.example/?url=http://127.0.0.1:11470/film",
            r"C:\films\film.mkv",
            "",
        ] {
            assert_eq!(engine().unlock(foreign), None, "{foreign}");
        }
        // A browser reads this one the same way: the rest is a path.
        let odd = engine()
            .unlock(r"http://127.0.0.1:11470\@evil.example/film")
            .unwrap();
        assert!(odd.starts_with("http://127.0.0.1:11470/noir_key="));
        assert!(odd.ends_with("/@evil.example/film"));
    }

    #[test]
    fn takes_keys_out_of_any_text() {
        let key = format!("/noir_key={}", "0a".repeat(32));
        let tracks = format!(r#"[{{"url":"http://a{key}/1","b":"http://a{key}/2?x=1"}}]"#);
        assert_eq!(
            without_keys(&tracks),
            r#"[{"url":"http://a/1","b":"http://a/2?x=1"}]"#
        );
        for text in ["", "أفلام", "/noir_key=0a", "/noir_key=", &format!("{key}0")] {
            assert_eq!(without_keys(text), text);
        }
    }
}
