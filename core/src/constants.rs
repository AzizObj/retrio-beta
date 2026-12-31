use std::{collections::HashMap, sync::OnceLock};

use chrono::{Datelike, Utc};
use once_cell::sync::Lazy;
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC};
use url::Url;

use crate::types::addon::{Descriptor, ExtraProp, Manifest, ManifestExtra, OptionsLimit};

pub const SCHEMA_VERSION_STORAGE_KEY: &str = "schema_version";
pub const PROFILE_STORAGE_KEY: &str = "profile";
pub const LIBRARY_STORAGE_KEY: &str = "library";
pub const LIBRARY_RECENT_STORAGE_KEY: &str = "library_recent";
pub const STREAMS_STORAGE_KEY: &str = "streams";
pub const SEARCH_HISTORY_STORAGE_KEY: &str = "search_history";
pub const STREAMING_SERVER_URLS_STORAGE_KEY: &str = "streaming_server_urls";
pub const NOTIFICATIONS_STORAGE_KEY: &str = "notifications";
pub const CALENDAR_STORAGE_KEY: &str = "calendar";
pub const DISMISSED_EVENTS_STORAGE_KEY: &str = "dismissed_events";
pub const CONTENT_SETTINGS_STORAGE_KEY: &str = "content_settings";
pub const STREAM_PRESETS_STORAGE_KEY: &str = "stream_presets";
pub const LIBRARY_COLLECTION_NAME: &str = "libraryItem";
pub const SEARCH_EXTRA_NAME: &str = "search";
pub const LAST_VIDEOS_IDS_EXTRA_NAME: &str = "lastVideosIds";
pub const CALENDAR_VIDEOS_IDS_EXTRA_NAME: &str = "calendarVideosIds";
/// `https://{ADDON_UR}/meta/...` resource
pub const META_RESOURCE_NAME: &str = "meta";
pub const STREAM_RESOURCE_NAME: &str = "stream";
/// `https://{ADDON_URL}/catalog/...` resource
pub const CATALOG_RESOURCE_NAME: &str = "catalog";
pub const SUBTITLES_RESOURCE_NAME: &str = "subtitles";
pub const PLAYER_RESOURCE_NAME: &str = "player";
pub const LIBRARY_RESOURCE_NAME: &str = "library";
pub const ADDON_MANIFEST_PATH: &str = "/manifest.json";
pub const ADDON_LEGACY_PATH: &str = "/stremio/v1";
pub const CATALOG_PAGE_SIZE: usize = 100;
pub const CATALOG_PREVIEW_SIZE: usize = 100;
pub const LIBRARY_RECENT_COUNT: usize = 200;
pub const NOTIFICATION_ITEMS_COUNT: usize = 100;
/// Maximum calendar items to fetch from `calendarIds` resource
pub const CALENDAR_ITEMS_COUNT: usize = 100;
pub const LIBRARY_EVENT_VIDEOS_COUNT: usize = 100;

/// Account age in days to be considered a new user
pub const NEW_USER_DAYS: chrono::Duration = chrono::Duration::days(30);

pub const OPEN_SUBTITLES_ADDON_ID: &str = "org.stremio.opensubtitlesv3";
pub const SUPPORTER_SUBTITLES_MAX_OFFSET_MS: i64 = 30_000;
pub const SUPPORTER_SUBTITLES_OFFSET_STEP_MS: i64 = 250;
pub const SUPPORTER_SUBTITLES_MAX_APPENDED_PER_LANGUAGE: usize = 3;
pub const SUPPORTER_SUBTITLES_MAX_FALLBACK_CANDIDATES: usize = 3;
pub const SUPPORTER_TOKEN_RENEW_BEFORE_SECONDS: i64 = 60;

/// A `LibraryItem` is considered watched once we've watched more than the `duration * threshold`:
///
/// `LibraryItem.state.time_watched` > `LibraryItem.state.duration` * [`WATCHED_THRESHOLD_COEF`]
pub const WATCHED_THRESHOLD_COEF: f64 = 0.7;
pub const CREDITS_THRESHOLD_COEF: f64 = 0.9;
/// The latest migration scheme version
pub const SCHEMA_VERSION: u32 = 31;
pub const IMDB_LINK_CATEGORY: &str = "imdb";
pub const GENRES_LINK_CATEGORY: &str = "Genres";
pub const CINEMETA_TOP_CATALOG_ID: &str = "top";
/// The best known names for the search, beside the manifest of the films.
pub const FEED_PATH: &str = "feed.json";
/// The list of what is new begins with these.
const FIRST_YEAR: i32 = 1920;
const FIRST_YEAR_OF_SERIES: u32 = 1950;
pub const IMDB_TITLE_PATH: &str = "title";
pub const YOUTUBE_ADDON_ID_PREFIX: &str = "yt_id:";
pub const URI_COMPONENT_ENCODE_SET: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'!')
    .remove(b'~')
    .remove(b'*')
    .remove(b'\'')
    .remove(b'(')
    .remove(b')');

pub const USER_LIKES_SUPPORTED_ID_PREFIXES: &[&str] = &["tt", "tmdb", "kitsu"];

pub const USER_LIKES_SUPPORTED_TYPES: &[&str] = &["movie", "series"];

pub static BASE64: base64::engine::general_purpose::GeneralPurpose =
    base64::engine::general_purpose::STANDARD;

/// The name of the addon with the films in every profile. Our engine answers for it, and no request goes to this address:
/// [`crate::addon_transport::films_transport`]
pub static CINEMETA_URL: Lazy<Url> = Lazy::new(|| {
    Url::parse("https://v3-cinemeta.strem.io/manifest.json").expect("CINEMETA_URL parse failed")
});
pub static USER_LIKES_API_URL: Lazy<Url> =
    Lazy::new(|| Url::parse("https://likes.stremio.com").expect("API_URL parse failed"));
pub static API_URL: Lazy<Url> =
    Lazy::new(|| Url::parse("https://api.strem.io").expect("API_URL parse failed"));
pub static LINK_API_URL: Lazy<Url> =
    Lazy::new(|| Url::parse("https://link.stremio.com").expect("LINK_API_URL parse failed"));
static OWN_SERVER_URL: OnceLock<Url> = OnceLock::new();
/// Where the server of this app listens. Every login, logout and deleted address leads back to it.
pub static STREAMING_SERVER_URL: Lazy<Url> = Lazy::new(|| {
    OWN_SERVER_URL.get().cloned().unwrap_or_else(|| {
        Url::parse("http://127.0.0.1:11470").expect("STREAMING_SERVER_URL parse failed")
    })
});
/// Tells the address before anything else starts, where the server of the app isn't at the usual one, as on a TV.
/// Only a server on this device can be its own.
pub fn set_own_server(address: &str) -> bool {
    Url::parse(address)
        .ok()
        .filter(|url| url.scheme() == "http" && url.host_str() == Some("127.0.0.1"))
        .is_some_and(|url| OWN_SERVER_URL.set(url).is_ok())
}
pub static IMDB_URL: Lazy<Url> =
    Lazy::new(|| Url::parse("https://imdb.com").expect("IMDB_URL parse failed"));
/// The addon with the films that nobody owns any more. Our engine answers for it, so this address is only a name too.
pub static FREE_FILMS_URL: Lazy<Url> = Lazy::new(|| {
    Url::parse("http://127.0.0.1:11470/free/manifest.json").expect("FREE_FILMS_URL parse failed")
});
/// The add-ons of a new profile. The list is ours to change: src/official_addons.json
pub static OFFICIAL_ADDONS: Lazy<Vec<Descriptor>> = Lazy::new(|| {
    let mut addons: Vec<Descriptor> = serde_json::from_str(include_str!("official_addons.json"))
        .expect("OFFICIAL_ADDONS parse failed");
    let year = Utc::now().year().max(FIRST_YEAR) as u32;
    for addon in addons
        .iter_mut()
        .filter(|addon| addon.transport_url == *CINEMETA_URL)
    {
        add_years(&mut addon.manifest, year);
    }
    addons
});

/// The list of what is new has every year until this one. A profile takes the newer version of an addon, so a new year
/// comes with one.
fn add_years(manifest: &mut Manifest, year: u32) {
    manifest.version.minor = year.into();
    let lists = manifest
        .catalogs
        .iter_mut()
        .filter(|catalog| catalog.id == "year");
    for catalog in lists {
        let first = match catalog.r#type.as_str() {
            "series" => FIRST_YEAR_OF_SERIES,
            _ => FIRST_YEAR as u32,
        };
        if let ManifestExtra::Full { props } = &mut catalog.extra {
            for prop in props.iter_mut().filter(|prop| prop.name == "genre") {
                prop.options = (first..=year).rev().map(|year| year.to_string()).collect();
            }
        }
    }
}
pub static SKIP_EXTRA_PROP: Lazy<ExtraProp> = Lazy::new(|| ExtraProp {
    name: "skip".to_owned(),
    is_required: false,
    options: vec![],
    options_limit: OptionsLimit::default(),
});
pub static VIDEO_HASH_EXTRA_PROP: Lazy<ExtraProp> = Lazy::new(|| ExtraProp {
    name: "videoHash".to_owned(),
    is_required: false,
    options: vec![],
    options_limit: OptionsLimit::default(),
});
pub static VIDEO_SIZE_EXTRA_PROP: Lazy<ExtraProp> = Lazy::new(|| ExtraProp {
    name: "videoSize".to_owned(),
    is_required: false,
    options: vec![],
    options_limit: OptionsLimit::default(),
});
pub static VIDEO_FILENAME_EXTRA_PROP: Lazy<ExtraProp> = Lazy::new(|| ExtraProp {
    name: "filename".to_owned(),
    is_required: false,
    options: vec![],
    options_limit: OptionsLimit::default(),
});
pub static LAST_VIDEOS_IDS_EXTRA_PROP: Lazy<ExtraProp> = Lazy::new(|| ExtraProp {
    name: "lastVideosIds".to_owned(),
    is_required: false,
    options: vec![],
    options_limit: OptionsLimit(1),
});
pub static CALENDAR_IDS_EXTRA_PROP: Lazy<ExtraProp> = Lazy::new(|| ExtraProp {
    name: "calendarVideosIds".to_owned(),
    is_required: false,
    options: vec![],
    options_limit: OptionsLimit(1),
});
pub static EPG_DATE_EXTRA_PROP: Lazy<ExtraProp> = Lazy::new(|| ExtraProp {
    name: "date".to_owned(),
    is_required: false,
    options: vec![],
    options_limit: OptionsLimit(1),
});
pub static TYPE_PRIORITIES: Lazy<HashMap<&'static str, i32>> = Lazy::new(|| {
    vec![
        ("all", 5),
        ("movie", 4),
        ("series", 3),
        ("channel", 2),
        ("tv", 1),
        ("other", i32::MIN),
    ]
    .into_iter()
    .collect()
});

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_films_come_with_every_year_until_now() {
        let films = OFFICIAL_ADDONS
            .iter()
            .find(|addon| addon.transport_url == *CINEMETA_URL)
            .unwrap();
        let mut manifest = films.manifest.to_owned();
        assert_eq!(manifest.version.minor as i32, Utc::now().year());
        add_years(&mut manifest, 2027);
        assert!(manifest.version.to_string() == "4.2027.0");
        let years = |r#type: &str| {
            let list = manifest
                .catalogs
                .iter()
                .find(|catalog| catalog.id == "year" && catalog.r#type == r#type);
            let genres = list
                .unwrap()
                .extra
                .iter()
                .next()
                .unwrap()
                .options
                .to_owned();
            (
                genres.len(),
                genres[0].to_owned(),
                genres.last().unwrap().to_owned(),
            )
        };
        assert_eq!(years("movie"), (108, "2027".to_owned(), "1920".to_owned()));
        assert_eq!(years("series"), (78, "2027".to_owned(), "1950".to_owned()));
    }
}
