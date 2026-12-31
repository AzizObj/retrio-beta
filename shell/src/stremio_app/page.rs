//! Reads and writes the JSON messages shared by the web page and the shell.

use std::{cell::RefCell, path::Path};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{discord, sync_folder::DeviceFile, video_processing};

pub type Channel = RefCell<Option<(flume::Sender<String>, flume::Receiver<String>)>>;

#[derive(Debug, PartialEq)]
pub enum FromPage {
    Hello,
    Call { name: String, value: Option<Value> },
}

pub fn read(text: &str) -> Option<FromPage> {
    let message: Value = serde_json::from_str(text).ok()?;
    let id = message.get("id")?.as_u64()?;
    let args = match message.get("args") {
        None | Some(Value::Null) => &[],
        Some(Value::Array(args)) => args.as_slice(),
        _ => return None,
    };
    match args.first() {
        Some(name) => Some(FromPage::Call {
            name: name.as_str()?.to_owned(),
            value: args.get(1).cloned(),
        }),
        None if id == 0 => Some(FromPage::Hello),
        None => None,
    }
}

pub fn hello(server: Option<&str>, mpv_config: Option<&str>) -> String {
    let mut properties = vec![json!([])];
    let gpu = video_processing::is_supported().to_string();
    let picker = server.is_some().to_string();
    let discord = discord::is_offered().to_string();
    for (name, value) in [
        ("shellVersion", env!("CARGO_PKG_VERSION")),
        ("gpuVideoProcessing", &gpu),
        ("subtitleSync", "true"),
        ("introFinder", "true"),
        ("seekPreview", "true"),
        ("syncFolder", "true"),
        ("upscaler", "true"),
        ("nativeInterfaceScale", "true"),
        ("pictureInPicture", "true"),
        ("nativeAssSubtitles", "true"),
        ("discord", &discord),
        ("subtitleFonts", "true"),
        ("cacheDirectoryPicker", &picker),
        ("streamingServerUrl", server.unwrap_or_default()),
        ("mpvConfig", mpv_config.unwrap_or_default()),
    ] {
        properties.push(json!(["", name, "", value]));
    }
    json!({
        "id": 0, "object": "transport", "type": 3,
        "data": { "transport": { "properties": properties, "signals": [], "methods": [["onEvent", ""]] } }
    })
    .to_string()
}

pub fn message(name: &str, value: impl Serialize) -> String {
    let value = serde_json::to_value(value).unwrap_or_else(|_| {
        eprintln!("A page message value could not be serialized.");
        Value::Null
    });
    json!({ "id": 1, "object": "transport", "type": 1, "args": [name, value] }).to_string()
}

pub fn window_visibility(visible: bool, visibility: u32, full_screen: bool) -> String {
    message(
        "win-visibility-changed",
        json!({ "visible": visible, "visibility": visibility, "isFullscreen": full_screen }),
    )
}

pub fn window_state(state: u32) -> String {
    message("win-state-changed", json!({ "state": state }))
}

pub fn mini_player(on: bool) -> String {
    message("win-pip-changed", json!({ "enabled": on }))
}

pub fn discord_status(connected: bool) -> String {
    message("discord-status", json!({ "connected": connected }))
}

pub fn open_address(address: &str, open: &str) -> String {
    message("open-address", json!({ "address": address, "open": open }))
}

pub fn secret(name: &str, value: Option<&str>) -> String {
    message("secret", json!({ "name": name, "value": value }))
}

pub fn sync_files(folder: Option<&Path>, files: anyhow::Result<Vec<DeviceFile>>) -> String {
    let (files, error) = match files {
        Ok(files) => (files, None),
        Err(error) => (Vec::new(), Some(error_text(error))),
    };
    let folder = folder.map(Path::to_string_lossy);
    message(
        "sync-files",
        json!({ "folder": folder, "files": files, "error": error }),
    )
}

pub fn sync_saved(result: anyhow::Result<()>) -> String {
    message(
        "sync-saved",
        json!({ "error": result.err().map(error_text) }),
    )
}

fn error_text(error: anyhow::Error) -> String {
    format!("{error:#}")
        .replace("\r\n", " ")
        .replace(['\r', '\n'], " ")
}

pub fn path_chosen(name: &str, request: u64, result: Result<Option<String>, String>) -> String {
    let (path, error) = match result {
        Ok(path) => (path, None),
        Err(error) => (None, Some(error)),
    };
    message(
        name,
        json!({ "requestId": request, "path": path, "error": error }),
    )
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderRequest {
    pub request_id: u64,
    pub server_url: String,
    pub directory: Option<String>,
}

#[derive(Deserialize)]
pub struct SecretRequest {
    pub name: String,
    pub value: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(text: String, name: &str, value: Value) {
        assert_eq!(
            serde_json::from_str::<Value>(&text).unwrap(),
            json!({ "id": 1, "object": "transport", "type": 1, "args": [name, value] })
        );
    }

    #[test]
    fn hello_has_all_properties_in_order() {
        let gpu = video_processing::is_supported().to_string();
        let discord = discord::is_offered().to_string();
        for (server, config, picker) in [
            (Some("http://localhost:100/"), Some("cfg"), "true"),
            (None, None, "false"),
        ] {
            assert_eq!(
                serde_json::from_str::<Value>(&hello(server, config)).unwrap(),
                json!({
                    "id": 0, "object": "transport", "type": 3,
                    "data": { "transport": {
                        "properties": [
                            [], ["", "shellVersion", "", env!("CARGO_PKG_VERSION")],
                            ["", "gpuVideoProcessing", "", gpu], ["", "subtitleSync", "", "true"],
                            ["", "introFinder", "", "true"], ["", "seekPreview", "", "true"],
                            ["", "syncFolder", "", "true"], ["", "upscaler", "", "true"],
                            ["", "nativeInterfaceScale", "", "true"], ["", "pictureInPicture", "", "true"],
                            ["", "nativeAssSubtitles", "", "true"], ["", "discord", "", discord], ["", "subtitleFonts", "", "true"],
                            ["", "cacheDirectoryPicker", "", picker],
                            ["", "streamingServerUrl", "", server.unwrap_or_default()],
                            ["", "mpvConfig", "", config.unwrap_or_default()]
                        ],
                        "signals": [], "methods": [["onEvent", ""]]
                    } }
                })
            );
        }
    }

    #[test]
    fn reads_hello_and_calls() {
        for text in [
            r#"{"id":0,"type":3}"#,
            r#"{"id":0,"args":null}"#,
            r#"{"id":0,"args":[]}"#,
        ] {
            assert_eq!(read(text), Some(FromPage::Hello), "{text}");
        }
        for (text, value) in [
            (r#"{"id":0,"type":6,"args":["app-ready"]}"#, None),
            (
                r#"{"id":0,"type":3,"args":["app-ready",null]}"#,
                Some(Value::Null),
            ),
            (
                r#"{"id":7,"args":["app-ready",{"x":2},"extra"]}"#,
                Some(json!({"x": 2})),
            ),
        ] {
            assert_eq!(
                read(text),
                Some(FromPage::Call {
                    name: "app-ready".into(),
                    value
                }),
                "{text}"
            );
        }
        for bad in [
            "bad",
            "[]",
            r#"{"args":["name"]}"#,
            r#"{"id":-1,"args":["name"]}"#,
            r#"{"id":1.5,"args":["name"]}"#,
            r#"{"id":"1","args":["name"]}"#,
            r#"{"id":0,"args":"name"}"#,
            r#"{"id":0,"args":[false]}"#,
            r#"{"id":1,"args":[]}"#,
            r#"{"id":1,"args":null}"#,
            r#"{"id":1}"#,
        ] {
            assert_eq!(read(bad), None, "{bad}");
        }
    }

    #[test]
    fn makes_messages_with_values_and_nulls() {
        struct Unserializable;
        impl Serialize for Unserializable {
            fn serialize<S: serde::Serializer>(&self, _: S) -> Result<S::Ok, S::Error> {
                Err(serde::ser::Error::custom("test failure"))
            }
        }
        check(message("test", [1, 2]), "test", json!([1, 2]));
        check(message("test", ()), "test", Value::Null);
        check(message("test", Unserializable), "test", Value::Null);
        check(
            window_visibility(true, 5, true),
            "win-visibility-changed",
            json!({"visible":true,"visibility":5,"isFullscreen":true}),
        );
        check(window_state(6), "win-state-changed", json!({"state":6}));
        check(
            mini_player(true),
            "win-pip-changed",
            json!({"enabled":true}),
        );
        check(
            discord_status(false),
            "discord-status",
            json!({"connected":false}),
        );
        check(
            open_address("magnet:link", "play"),
            "open-address",
            json!({"address":"magnet:link","open":"play"}),
        );
        check(
            secret("key", Some("value")),
            "secret",
            json!({"name":"key","value":"value"}),
        );
        check(
            secret("key", None),
            "secret",
            json!({"name":"key","value":null}),
        );
        let files = vec![DeviceFile {
            device: "a".into(),
            text: "b".into(),
        }];
        let serialized_files = serde_json::to_value(&files).unwrap();
        check(
            sync_files(Some(Path::new("folder")), Ok(files)),
            "sync-files",
            json!({"folder":"folder","files":serialized_files,"error":null}),
        );
        let error = || anyhow::anyhow!("cause").context("first\r\nsecond");
        check(
            sync_files(None, Err(error())),
            "sync-files",
            json!({"folder":null,"files":[],"error":"first second: cause"}),
        );
        check(sync_saved(Ok(())), "sync-saved", json!({"error":null}));
        check(
            sync_saved(Err(error())),
            "sync-saved",
            json!({"error":"first second: cause"}),
        );
        check(
            path_chosen("chosen", 9, Ok(Some("folder".into()))),
            "chosen",
            json!({"requestId":9,"path":"folder","error":null}),
        );
        check(
            path_chosen("chosen", 9, Ok(None)),
            "chosen",
            json!({"requestId":9,"path":null,"error":null}),
        );
        check(
            path_chosen("chosen", 9, Err("bad".into())),
            "chosen",
            json!({"requestId":9,"path":null,"error":"bad"}),
        );
    }

    #[test]
    fn reads_folder_and_secret_requests() {
        let folder: FolderRequest = serde_json::from_str(
            r#"{"requestId":3,"serverUrl":"http://localhost:80","directory":null}"#,
        )
        .unwrap();
        assert_eq!(folder.clone().request_id, 3);
        assert_eq!(folder.server_url, "http://localhost:80");
        assert_eq!(folder.directory, None);
        let secret: SecretRequest =
            serde_json::from_str(r#"{"name":"key","value":"value"}"#).unwrap();
        assert_eq!(secret.name, "key");
        assert_eq!(secret.value.as_deref(), Some("value"));
    }
}
