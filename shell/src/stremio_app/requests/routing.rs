//! Converts page messages into typed requests without doing any work.

use serde::Deserialize;
use serde_json::{json, Value};

use super::{WindowRequest, Work};
use crate::stremio_app::page::{self, FromPage};

pub(super) enum Action {
    Window(WindowRequest),
    Work(Work),
    Player(String),
    SubtitleSync(Option<Value>),
    CancelSubtitleSync,
    PrepareFilm(Option<Value>),
    Discord(Discord),
}

pub(super) enum Discord {
    Connect,
    Disconnect,
    Set(Activity),
    Clear,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct Activity {
    pub state: Option<String>,
    pub details: Option<String>,
    pub image: Option<String>,
    pub start_timestamp: Option<i64>,
    pub end_timestamp: Option<i64>,
}

pub(super) fn read(text: &str) -> Option<Action> {
    let FromPage::Call { name, value } = page::read(text)? else {
        return Some(Action::Work(Work::Hello));
    };
    let field = |key: &str| value.as_ref()?.get(key);
    let text = || value.as_ref()?.as_str().map(str::to_owned);
    let request_id = || field("requestId")?.as_u64();

    use Action::{Window, Work as OnWorker};
    Some(match name.as_str() {
        "app-ready" => Window(WindowRequest::Ready),
        "splash-ready" => Window(WindowRequest::HideSplash),
        "app-load-error" => Window(WindowRequest::LoadFailed(text()?)),
        "app-page-lost" => Window(WindowRequest::PageLost {
            all: field("all")?.as_bool()?,
        }),
        "app-error" => Window(WindowRequest::AppError(value.unwrap_or(Value::Null))),
        "web-error" => OnWorker(Work::WebError(text()?)),
        "quit" => Window(WindowRequest::Quit),
        "win-focus" => Window(WindowRequest::Focus),
        "win-set-visibility" => Window(WindowRequest::FullScreen(field("fullscreen")?.as_bool()?)),
        "win-set-pip" => Window(WindowRequest::MiniPlayer(field("enabled")?.as_bool()?)),
        "win-set-interface-scale" => {
            let scale = field("scale")?.as_u64()?;
            if !(75..=225).contains(&scale) {
                return None;
            }
            Window(WindowRequest::Scale(scale))
        }
        "set-language" => OnWorker(Work::Language(text()?)),
        "open-external" => OnWorker(Work::OpenExternal(text()?)),
        "open-licenses" => OnWorker(Work::OpenLicenses),
        "play-external" => OnWorker(Work::PlayExternal(text()?)),
        "read-log" => OnWorker(Work::ReadLog),
        "read-open-address" => OnWorker(Work::ReadOpenAddress(text()?)),
        "pick-cache-directory" => Window(WindowRequest::CacheFolder(decode(value)?)),
        "pick-mpv-config" => Window(WindowRequest::MpvConfig(request_id()?)),
        "reset-mpv-config" => OnWorker(Work::MpvConfig {
            id: request_id()?,
            path: Some(String::new()),
        }),
        "sync-choose" => Window(WindowRequest::SyncFolder),
        "sync-read" => OnWorker(Work::SyncRead),
        "sync-save" => OnWorker(Work::SyncSave(decode(value)?)),
        "sync-leave" => OnWorker(Work::SyncLeave),
        "read-secret" => OnWorker(Work::ReadSecret(text()?)),
        "save-secret" => OnWorker(Work::SaveSecret(decode(value)?)),
        "set-subtitle-font" => OnWorker(Work::SubtitleFont(value)),
        "subtitle-sync-start" => Action::SubtitleSync(value),
        "subtitle-sync-cancel" => Action::CancelSubtitleSync,
        "prepare-film" => Action::PrepareFilm(value),
        "autoupdater-notif-clicked" => OnWorker(Work::SetUpUpdate),
        "discord-connect" => Action::Discord(Discord::Connect),
        "discord-disconnect" => Action::Discord(Discord::Disconnect),
        "discord-set-activity" => {
            let activity = match value {
                None | Some(Value::Null) => Activity::default(),
                value => decode(value)?,
            };
            Action::Discord(Discord::Set(activity))
        }
        "discord-clear-activity" => Action::Discord(Discord::Clear),
        "media.status" | "media.metadata" => return None,
        _ if name.starts_with("mpv-") => Action::Player(json!([name, value]).to_string()),
        _ => OnWorker(Work::Unsupported(name)),
    })
}

fn decode<T: serde::de::DeserializeOwned>(value: Option<Value>) -> Option<T> {
    serde_json::from_value(value?).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call(name: &str, value: Value) -> Option<Action> {
        read(&json!({"id": 0, "args": [name, value]}).to_string())
    }

    #[test]
    fn distinguishes_calls_with_the_same_id() {
        use WindowRequest::*;
        assert!(matches!(
            read(r#"{"id":0}"#),
            Some(Action::Work(Work::Hello))
        ));
        for (name, expected) in [
            ("app-ready", Ready),
            ("splash-ready", HideSplash),
            ("quit", Quit),
            ("win-focus", Focus),
            ("sync-choose", SyncFolder),
        ] {
            let Some(Action::Window(actual)) = call(name, Value::Null) else {
                panic!("{}", name)
            };
            assert_eq!(
                std::mem::discriminant(&actual),
                std::mem::discriminant(&expected)
            );
        }
        assert!(
            matches!(call("app-load-error", json!("lost")), Some(Action::Window(LoadFailed(s))) if s == "lost")
        );
        assert!(
            matches!(call("app-error", json!([1])), Some(Action::Window(AppError(v))) if v == json!([1]))
        );
        assert!(matches!(
            call("win-set-visibility", json!({"fullscreen": true})),
            Some(Action::Window(FullScreen(true)))
        ));
        assert!(matches!(
            call("win-set-pip", json!({"enabled": false})),
            Some(Action::Window(MiniPlayer(false)))
        ));
        for scale in [75, 100, 225] {
            let action = call("win-set-interface-scale", json!({"scale": scale}));
            assert!(matches!(action, Some(Action::Window(Scale(s))) if s == scale));
        }
        assert!(matches!(
            call("pick-mpv-config", json!({"requestId": 7})),
            Some(Action::Window(MpvConfig(7)))
        ));
        let data =
            json!({"requestId": 4, "serverUrl": "http://localhost:9000", "directory": "D:/cache"});
        let Some(Action::Window(CacheFolder(request))) = call("pick-cache-directory", data) else {
            panic!("expected the cache picker");
        };
        assert_eq!(request.request_id, 4);
        assert_eq!(request.server_url, "http://localhost:9000");
        assert_eq!(request.directory.as_deref(), Some("D:/cache"));
    }

    #[test]
    fn rejects_wrong_values_for_typed_calls() {
        for name in [
            "app-load-error",
            "app-page-lost",
            "web-error",
            "set-language",
            "open-external",
            "play-external",
            "read-open-address",
            "read-secret",
            "win-set-visibility",
            "win-set-pip",
            "pick-cache-directory",
            "pick-mpv-config",
            "reset-mpv-config",
            "sync-save",
            "save-secret",
            "discord-set-activity",
        ] {
            assert!(call(name, json!(42)).is_none(), "{}", name);
        }
        for scale in [json!(74), json!(226), json!(100.5), json!("100"), json!(-1)] {
            assert!(call("win-set-interface-scale", json!({ "scale": scale })).is_none());
        }
        for ignored in ["media.status", "media.metadata"] {
            assert!(call(ignored, json!(42)).is_none());
        }
        assert!(read("not a message").is_none());
    }

    #[test]
    fn forwards_player_values_verbatim_as_json() {
        for (name, value) in [
            ("mpv-command", json!(["x", true, 1])),
            ("mpv-other", Value::Null),
        ] {
            let Some(Action::Player(actual)) = call(name, value.clone()) else {
                panic!("{}", name)
            };
            assert_eq!(
                serde_json::from_str::<Value>(&actual).unwrap(),
                json!([name, value])
            );
        }
        assert!(matches!(call("unrecognized", json!("unused")),
                Some(Action::Work(Work::Unsupported(name))) if name == "unrecognized"));
    }

    #[test]
    fn routes_ordered_work_and_default_discord_activity() {
        assert!(matches!(
            call("read-log", Value::Null),
            Some(Action::Work(Work::ReadLog))
        ));
        assert!(
            matches!(call("read-open-address", json!("a")), Some(Action::Work(Work::ReadOpenAddress(s))) if s == "a")
        );
        assert!(matches!(call("reset-mpv-config", json!({"requestId": 8})),
            Some(Action::Work(Work::MpvConfig { id: 8, path: Some(path) })) if path.is_empty()));
        assert!(matches!(call("read-secret", json!("choice")),
            Some(Action::Work(Work::ReadSecret(name))) if name == "choice"));
        assert!(
            matches!(call("save-secret", json!({"name": "choice", "value": null})),
            Some(Action::Work(Work::SaveSecret(page::SecretRequest { name, value: None }))) if name == "choice")
        );
        assert!(matches!(
            call("sync-read", Value::Null),
            Some(Action::Work(Work::SyncRead))
        ));
        assert!(matches!(
            call("sync-leave", Value::Null),
            Some(Action::Work(Work::SyncLeave))
        ));
        assert!(matches!(
            call("discord-set-activity", json!({"startTimestamp": -40})),
            Some(Action::Discord(Discord::Set(Activity {
                state: None,
                image: None,
                start_timestamp: Some(-40),
                ..
            })))
        ));
    }
}
