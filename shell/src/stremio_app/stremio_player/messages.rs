//! Validates player requests and serializes player events for the page.

use std::path::{Component, Prefix};

use serde_json::{json, Value as Json};
use url::Url;

use crate::stremio_app::{
    intro, local_file, page, seek_preview,
    stremio_server::{engine, is_server_address},
    upscaler::Mode,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Flag,
    Whole,
    Number,
    Text,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Flag(bool),
    Number(f64),
    Text(String),
}

#[derive(Debug, PartialEq)]
pub enum Request {
    Watch {
        name: &'static str,
        kind: Kind,
    },
    Set {
        name: &'static str,
        value: Value,
    },
    Open {
        address: String,
        start: Option<f64>,
    },
    Close,
    AddSubtitle {
        address: String,
        title: String,
        language: String,
    },
    RemoveSubtitle(u64),
    GpuVideoProcessing(bool),
    Upscaler {
        mode: Mode,
        chosen: bool,
    },
    CompareUpscaler(bool),
    FindIntro(intro::Request),
    SeekPreview(seek_preview::Request),
}

#[derive(Debug, PartialEq, Eq)]
pub enum Refused {
    NotUnderstood,
    UnsafeVideo,
    UnsafeSubtitle,
}

use Refused::NotUnderstood;

const PROPERTIES: &[(Kind, &[&str])] = &[
    (
        Kind::Flag,
        &[
            "pause",
            "paused-for-cache",
            "seeking",
            "eof-reached",
            "keepaspect",
            "sub-ass-force-margins",
            "sub-bold",
        ],
    ),
    (Kind::Whole, &["aid", "vid", "sid"]),
    (
        Kind::Number,
        &[
            "time-pos",
            "mute",
            "volume",
            "duration",
            "file-size",
            "sub-delay",
            "sub-scale",
            "cache-buffering-state",
            "demuxer-cache-time",
            "sub-pos",
            "speed",
            "panscan",
        ],
    ),
    (
        Kind::Text,
        &[
            "current-ao",
            "ffmpeg-version",
            "force-media-title",
            "hwdec",
            "input-default-bindings",
            "input-vo-keyboard",
            "metadata",
            "mpv-version",
            "osc",
            "path",
            "sub-ass-override",
            "sub-back-color",
            "sub-border-color",
            "sub-color",
            "sub-font",
            "sub-fonts-dir",
            "track-list",
            "vf",
            "video-params",
            "vo",
        ],
    ),
];

fn property(name: &Json) -> Option<(&'static str, Kind)> {
    let name = name.as_str()?;
    PROPERTIES.iter().find_map(|(kind, names)| {
        names
            .iter()
            .copied()
            .find(|&candidate| candidate == name)
            .map(|name| (name, *kind))
    })
}

pub fn read(text: &str) -> Result<Request, Refused> {
    let (name, value): (String, Json) = serde_json::from_str(text).map_err(|_| NotUnderstood)?;
    match name.as_str() {
        "mpv-observe-prop" => {
            let (name, kind) = property(&value).ok_or(NotUnderstood)?;
            Ok(Request::Watch { name, kind })
        }
        "mpv-set-prop" => set(&value).ok_or(NotUnderstood),
        "mpv-command" => command(&value),
        "mpv-set-gpu-video-processing" => value
            .as_bool()
            .map(Request::GpuVideoProcessing)
            .ok_or(NotUnderstood),
        "mpv-set-upscaler" => {
            let (mode, chosen) = serde_json::from_value(value).map_err(|_| NotUnderstood)?;
            Ok(Request::Upscaler { mode, chosen })
        }
        "mpv-compare-upscaler" => value
            .as_bool()
            .map(Request::CompareUpscaler)
            .ok_or(NotUnderstood),
        "mpv-find-intro" => serde_json::from_value(value)
            .map(Request::FindIntro)
            .map_err(|_| NotUnderstood),
        "mpv-seek-preview" => serde_json::from_value(value)
            .map(Request::SeekPreview)
            .map_err(|_| NotUnderstood),
        _ => Err(NotUnderstood),
    }
}

fn set(value: &Json) -> Option<Request> {
    let [name, value] = value.as_array()?.as_slice() else {
        return None;
    };
    let (name, _) = property(name)?;
    let value = match value {
        Json::Bool(flag) => Value::Flag(*flag),
        Json::Number(number) => Value::Number(number.as_f64()?),
        Json::String(text) => Value::Text(text.clone()),
        _ => return None,
    };
    Some(Request::Set { name, value })
}

fn command(value: &Json) -> Result<Request, Refused> {
    let args: Vec<_> = value
        .as_array()
        .and_then(|args| args.iter().map(Json::as_str).collect())
        .ok_or(NotUnderstood)?;
    match args.as_slice() {
        ["loadfile", address] => open(address, None),
        ["loadfile", address, "replace", start] | ["loadfile", address, "replace", "-1", start] => {
            let start: f64 = start
                .strip_prefix("start=")
                .and_then(|start| start.parse().ok())
                .filter(|start: &f64| start.is_finite() && !start.is_sign_negative())
                .ok_or(NotUnderstood)?;
            open(address, Some(start))
        }
        ["stop"] => Ok(Request::Close),
        ["sub-add", address, "auto", title, language] => {
            if !safe_address(address) && !ass_memory(address) {
                return Err(Refused::UnsafeSubtitle);
            }
            Ok(Request::AddSubtitle {
                address: (*address).into(),
                title: (*title).into(),
                language: (*language).into(),
            })
        }
        ["sub-remove", id] if id.bytes().all(|byte| byte.is_ascii_digit()) => id
            .parse()
            .ok()
            .filter(|id| *id > 0)
            .map(Request::RemoveSubtitle)
            .ok_or(NotUnderstood),
        _ => Err(NotUnderstood),
    }
}

fn open(address: &str, start: Option<f64>) -> Result<Request, Refused> {
    safe_address(address)
        .then(|| Request::Open {
            address: address.into(),
            start,
        })
        .ok_or(Refused::UnsafeVideo)
}

fn safe_address(address: &str) -> bool {
    if address.bytes().any(|byte| byte.is_ascii_control()) {
        return false;
    }
    if let Some(path) = local_file::path(address) {
        return path.is_absolute()
            && !path.as_os_str().to_string_lossy().contains('\0')
            && matches!(
                path.components().next(),
                Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))
            );
    }
    // mpv receives the original address, so require an explicit authority in that spelling too.
    let Some((_, authority)) = address.split_once("://") else {
        return false;
    };
    if address.trim() != address || address.contains('\\') || authority.starts_with('/') {
        return false;
    }
    Url::parse(address).is_ok_and(|url| {
        url.host().is_some()
            && matches!(
                url.scheme(),
                "ftp"
                    | "http"
                    | "https"
                    | "mms"
                    | "mmsh"
                    | "rtmp"
                    | "rtmpe"
                    | "rtmps"
                    | "rtmpt"
                    | "rtp"
                    | "rtsp"
                    | "rtsps"
                    | "srt"
                    | "udp"
            )
    })
}

fn ass_memory(address: &str) -> bool {
    address.strip_prefix("memory://").is_some_and(|text| {
        let text = text.strip_prefix('\u{feff}').unwrap_or(text);
        text.trim_start().starts_with('[') && !text.contains('\0')
    })
}

pub fn patience(address: &str) -> f64 {
    if is_server_address(address) {
        60.0
    } else {
        15.0
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Change<'a> {
    Flag(bool),
    Whole(i64),
    Number(f64),
    Text(&'a str),
}

pub fn changed(name: &str, change: Change<'_>) -> Option<String> {
    let data = match change {
        Change::Flag(flag) => Json::Bool(flag),
        Change::Whole(number) => json!(number as f64),
        Change::Number(number) => json!(number),
        Change::Text(text) => {
            let text = engine::for_page(text);
            if matches!(name, "track-list" | "video-params" | "metadata") {
                serde_json::from_str(&text).ok()?
            } else {
                Json::String(text.into_owned())
            }
        }
    };
    (!data.is_null())
        .then(|| page::message("mpv-prop-change", json!({ "name": name, "data": data })))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum End {
    Finished,
    Stopped,
    Redirected,
    Failed,
    Quit,
    Other,
}

pub fn ended(end: End) -> String {
    let reason = match end {
        End::Finished => "eof",
        End::Stopped => "stop",
        End::Redirected => "redirect",
        End::Failed => "error",
        End::Quit => "quit",
        End::Other => "other",
    };
    let mut value = json!({ "reason": reason });
    if end == End::Failed {
        value["error"] = json!({ "message": "Unknown error", "critical": false });
    }
    page::message("mpv-event-ended", value)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Failure {
    NotLoaded,
    NotSupported,
}

pub fn failed(failure: Failure) -> String {
    let (code, message) = match failure {
        Failure::NotLoaded => (3, "Stream failed to load"),
        Failure::NotSupported => (2, "Stream is not supported"),
    };
    page::message(
        "mpv-event-ended",
        json!({
            "reason": "error",
            "error": { "code": code, "message": message, "critical": true }
        }),
    )
}

pub fn video_ready(load_id: u64, ready: bool) -> String {
    page::message(
        "mpv-event-video-ready",
        json!({ "loadId": load_id, "ready": ready }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(name: &str, value: Json) -> Result<Request, Refused> {
        read(&json!([name, value]).to_string())
    }

    fn mpv(args: Json) -> Result<Request, Refused> {
        request("mpv-command", args)
    }

    #[test]
    fn observes_and_sets_only_known_properties() {
        for &(kind, names) in PROPERTIES {
            for &name in names {
                assert_eq!(
                    request("mpv-observe-prop", json!(name)),
                    Ok(Request::Watch { name, kind })
                );
                for (input, value) in [
                    (json!(false), Value::Flag(false)),
                    (json!(7.5), Value::Number(7.5)),
                    (json!("test"), Value::Text("test".into())),
                ] {
                    assert_eq!(
                        request("mpv-set-prop", json!([name, input])),
                        Ok(Request::Set { name, value })
                    );
                }
            }
        }
        for input in [
            json!(["pause", null]),
            json!(["pause", []]),
            json!(["pause", {}]),
            json!(["other", true]),
            json!(["pause", true, false]),
        ] {
            assert_eq!(request("mpv-set-prop", input), Err(NotUnderstood));
        }
        assert_eq!(
            request("mpv-observe-prop", json!("other")),
            Err(NotUnderstood)
        );
    }

    #[test]
    fn accepts_property_values_sent_by_the_page() {
        for (name, input, value) in [
            ("mute", json!("no"), Value::Text("no".into())),
            ("mute", json!("yes"), Value::Text("yes".into())),
            ("sid", json!("no"), Value::Text("no".into())),
            ("sid", json!("2"), Value::Text("2".into())),
            ("aid", json!("1"), Value::Text("1".into())),
            ("osc", json!(true), Value::Flag(true)),
            ("input-default-bindings", json!(true), Value::Flag(true)),
            ("input-vo-keyboard", json!(true), Value::Flag(true)),
            ("pause", json!(true), Value::Flag(true)),
            ("volume", json!(70), Value::Number(70.0)),
        ] {
            assert_eq!(
                request("mpv-set-prop", json!([name, input])),
                Ok(Request::Set { name, value }),
                "{name} = {input}"
            );
        }
    }

    #[test]
    fn accepts_each_request_form() {
        let address = "https://example.com/video";
        assert_eq!(
            mpv(json!(["loadfile", address])),
            Ok(Request::Open {
                address: address.into(),
                start: None
            })
        );
        for args in [
            json!(["loadfile", address, "replace", "start=+12.5"]),
            json!(["loadfile", address, "replace", "-1", "start=+12.5"]),
        ] {
            assert_eq!(
                mpv(args),
                Ok(Request::Open {
                    address: address.into(),
                    start: Some(12.5)
                })
            );
        }
        assert_eq!(mpv(json!(["stop"])), Ok(Request::Close));
        assert_eq!(
            mpv(json!(["sub-add", address, "auto", "Title", "chi"])),
            Ok(Request::AddSubtitle {
                address: address.into(),
                title: "Title".into(),
                language: "chi".into(),
            })
        );
        assert_eq!(
            mpv(json!(["sub-remove", "7"])),
            Ok(Request::RemoveSubtitle(7))
        );
        assert_eq!(
            request("mpv-set-gpu-video-processing", json!(true)),
            Ok(Request::GpuVideoProcessing(true))
        );
        assert_eq!(
            request("mpv-set-upscaler", json!(["natural", true])),
            Ok(Request::Upscaler {
                mode: Mode::Natural,
                chosen: true,
            })
        );
        assert_eq!(
            request("mpv-compare-upscaler", json!(false)),
            Ok(Request::CompareUpscaler(false))
        );
        assert_eq!(
            request(
                "mpv-find-intro",
                json!({"playback":3,"show":"x","season":"s","episode":"e"})
            ),
            Ok(Request::FindIntro(intro::Request {
                playback: 3,
                show: "x".into(),
                season: "s".into(),
                episode: "e".into()
            },))
        );
        assert_eq!(
            request("mpv-seek-preview", json!({"time":8.5,"video":2})),
            Ok(Request::SeekPreview(seek_preview::Request {
                time: 8.5,
                video: 2,
                ahead: false
            },))
        );
        for address in ["http://127.0.0.1:8080/video", address] {
            let expected = if is_server_address(address) {
                60.0
            } else {
                15.0
            };
            assert_eq!(patience(address), expected);
        }
    }

    #[test]
    fn refuses_other_commands_and_options() {
        let address = "https://example.com/video";
        for args in [
            json!(["loadfile", address, "append", "start=+12.5"]),
            json!(["loadfile", address, "replace"]),
            json!(["loadfile", address, "replace", "0", "start=+12.5"]),
            json!(["loadfile", address, "replace", -1, "start=+12.5"]),
            json!(["loadfile", address, "replace", "stream-dump=out"]),
            json!(["loadfile", address, "replace", "start=+0,stream-dump=out"]),
            json!(["loadfile", address, "replace", "start=-1"]),
            json!(["loadfile", address, "replace", "start=NaN"]),
            json!(["loadfile", address, "replace", "start=+inf"]),
            json!(["loadfile", address, "replace", "start=+0", "extra"]),
            json!(["sub-add", address, "select", "", ""]),
            json!(["sub-add", address, "cached", "", ""]),
            json!(["sub-remove", 1]),
            json!(["sub-remove", "0"]),
            json!(["sub-remove", "-2"]),
            json!(["stop", "extra"]),
            json!(["quit"]),
        ] {
            assert_eq!(mpv(args.clone()), Err(NotUnderstood), "{args}");
        }
        for input in [
            r#"["mpv-command"]"#,
            r#"["mpv-command",["stop"],0]"#,
            r#"{"name":"mpv-command"}"#,
        ] {
            assert_eq!(read(input), Err(NotUnderstood));
        }
    }

    #[test]
    fn accepts_only_local_drives_supported_hosts_and_ass_memory() {
        for address in [
            "https://example.com/a",
            "rtsp://192.0.2.2/a",
            "http://[::1]:80/a",
            r"C:\Movies\film.mkv",
            "D:/Movies/film.mkv",
            "file:///C:/Movies/film.mkv",
        ] {
            assert!(
                matches!(mpv(json!(["loadfile", address])), Ok(Request::Open { .. })),
                "{}",
                address
            );
            assert!(
                matches!(
                    mpv(json!(["sub-add", address, "auto", "", ""])),
                    Ok(Request::AddSubtitle { .. })
                ),
                "{}",
                address
            );
        }
        for address in [
            "file://server/share/a.mkv",
            "file:///%5C%5Cserver/share/a.mkv",
            r"\\server\share\a.mkv",
            "//server/share/a.mkv",
            "https:",
            "",
            "film.mkv",
            "C:film.mkv",
            "http:///example.com",
            "https:example.com",
            "edl://video",
            "lavfi://video",
            "av://video",
            "ytdl://video",
            "memory://# mpv EDL v0",
            "memory://#EXTM3U",
            "https://example.com/\nvideo",
        ] {
            assert_eq!(
                mpv(json!(["loadfile", address])),
                Err(Refused::UnsafeVideo),
                "{address:?}"
            );
            assert_eq!(
                mpv(json!(["sub-add", address, "auto", "", ""])),
                Err(Refused::UnsafeSubtitle),
                "{address:?}"
            );
        }
        let address = "memory://\u{feff} \r\n[Script Info]\nTitle: subtitles";
        assert!(matches!(
            mpv(json!(["sub-add", address, "auto", "", ""])),
            Ok(Request::AddSubtitle { .. })
        ));
        assert_eq!(mpv(json!(["loadfile", address])), Err(Refused::UnsafeVideo));
    }

    fn outgoing(actual: String, name: &str, data: Json) {
        assert_eq!(
            serde_json::from_str::<Json>(&actual).unwrap(),
            json!({"id":1,"object":"transport","type":1,"args":[name,data]})
        );
    }

    #[test]
    fn serializes_changes_with_real_values() {
        for (name, change, data) in [
            ("pause", Change::Flag(true), json!(true)),
            ("sid", Change::Whole(1), json!(1.0)),
            ("volume", Change::Number(15.5), json!(15.5)),
            (
                "hwdec",
                Change::Text("auto"),
                json!(engine::for_page("auto")),
            ),
            ("track-list", Change::Text("[{}]"), json!([{}])),
            (
                "video-params",
                Change::Text(r#"{"w":640}"#),
                json!({"w":640}),
            ),
            ("metadata", Change::Text("{}"), json!({})),
        ] {
            outgoing(
                changed(name, change).unwrap(),
                "mpv-prop-change",
                json!({"name":name,"data":data}),
            );
        }
        assert_eq!(changed("track-list", Change::Text("invalid")), None);
        assert_eq!(changed("metadata", Change::Text("null")), None);
        assert_eq!(changed("volume", Change::Number(f64::NAN)), None);
        assert_eq!(changed("volume", Change::Number(f64::INFINITY)), None);
    }

    #[test]
    fn serializes_end_failure_and_video_ready() {
        for (end, reason) in [
            (End::Finished, "eof"),
            (End::Stopped, "stop"),
            (End::Redirected, "redirect"),
            (End::Quit, "quit"),
            (End::Other, "other"),
        ] {
            outgoing(ended(end), "mpv-event-ended", json!({"reason":reason}));
        }
        outgoing(
            ended(End::Failed),
            "mpv-event-ended",
            json!({"reason":"error","error":{"message":"Unknown error","critical":false}}),
        );
        for (failure, code, message) in [
            (Failure::NotLoaded, 3, "Stream failed to load"),
            (Failure::NotSupported, 2, "Stream is not supported"),
        ] {
            outgoing(
                failed(failure),
                "mpv-event-ended",
                json!({"reason":"error","error":{"code":code,"message":message,"critical":true}}),
            );
        }
        outgoing(
            video_ready(7, true),
            "mpv-event-video-ready",
            json!({"loadId":7,"ready":true}),
        );
    }
}
