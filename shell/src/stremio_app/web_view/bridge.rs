//! Defines the document bridge and the native messages exchanged through it.

use serde::Serialize;
use serde_json::json;
use webview2_sys::WebErrorStatus;

use super::super::page;

pub(super) const SCRIPT: &str = r#"
(() => {
    if (window.top !== window) return;

    const webview = window.chrome.webview;
    const transport = {
        onmessage: null,
        send(text) {
            webview.postMessage(String(text));
        }
    };
    window.qt = { ...window.qt, webChannelTransport: transport };
    webview.addEventListener("message", event => {
        if (typeof transport.onmessage === "function") transport.onmessage(event);
    });

    const keepNativeMenu = event => {
        if (event.shiftKey && event.button === 2) event.stopImmediatePropagation();
    };
    window.addEventListener("contextmenu", keepNativeMenu, true);
    window.addEventListener("mouseup", keepNativeMenu, true);

    const playExternal = event => {
        const link = event.composedPath().find(node => node instanceof HTMLAnchorElement && node.hasAttribute("href"));
        if (!link) return;
        const address = link.href;
        if (address.startsWith("data:application/octet-stream;charset=utf-8;base64,") || address.startsWith("vlc:")) {
            event.preventDefault();
            event.stopImmediatePropagation();
            transport.send(JSON.stringify({ id: 1, args: ["play-external", address] }));
        }
    };
    window.addEventListener("click", playExternal, true);
    window.addEventListener("auxclick", event => {
        if (event.button === 1) playExternal(event);
    }, true);
})();
"#;

pub(super) const CANCELED: u32 = WebErrorStatus::OperationCanceled as u32;

const ERROR_NAMES: [&str; 19] = [
    "Unknown",
    "CertificateCommonNameIsIncorrect",
    "CertificateExpired",
    "ClientCertificateContainsErrors",
    "CertificateRevoked",
    "CertificateIsInvalid",
    "ServerUnreachable",
    "Timeout",
    "ErrorHttpInvalidServerResponse",
    "ConnectionAborted",
    "ConnectionReset",
    "Disconnected",
    "CannotConnect",
    "HostNameNotResolved",
    "OperationCanceled",
    "RedirectFailed",
    "UnexpectedError",
    "ValidAuthenticationCredentialsRequired",
    "ValidProxyAuthenticationRequired",
];

fn from_page(name: &str, value: impl Serialize) -> String {
    json!({ "id": 1, "args": [name, value] }).to_string()
}

pub(super) fn load_error(status: u32) -> Option<String> {
    if status == CANCELED {
        return None;
    }
    let name = ERROR_NAMES
        .get(status as usize)
        .map_or_else(|| status.to_string(), |name| (*name).to_owned());
    Some(from_page("app-load-error", name))
}

pub(super) fn unknown_load_error() -> String {
    from_page(
        "app-load-error",
        ERROR_NAMES[WebErrorStatus::Unknown as usize],
    )
}

/// The page is gone, and with `all` everything of Edge that showed it.
pub(super) fn page_lost(all: bool) -> String {
    from_page("app-page-lost", json!({ "all": all }))
}

/// What a page says when it leaves the player. A lost one can't.
pub(super) fn stop_player() -> String {
    from_page("mpv-command", ["stop"])
}

pub(super) fn fullscreen(on: bool) -> String {
    from_page("win-set-visibility", json!({ "fullscreen": on }))
}

pub(super) fn media_key(key: &str) -> String {
    page::message("media-key", key)
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    #[test]
    fn reports_a_named_navigation_error_and_ignores_cancellation() {
        let failure = load_error(WebErrorStatus::CannotConnect as u32).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&failure).unwrap(),
            json!({ "id": 1, "args": ["app-load-error", "CannotConnect"] }),
        );
        assert_eq!(
            page::read(&failure),
            Some(page::FromPage::Call {
                name: "app-load-error".into(),
                value: Some(json!("CannotConnect"))
            }),
        );
        assert!(load_error(CANCELED).is_none());
    }

    #[test]
    fn reports_status_codes_from_newer_webview_runtimes() {
        for (code, name) in [
            (17, "ValidAuthenticationCredentialsRequired"),
            (18, "ValidProxyAuthenticationRequired"),
            (99, "99"),
        ] {
            let text = load_error(code).unwrap();
            assert_eq!(
                serde_json::from_str::<Value>(&text).unwrap(),
                json!({ "id": 1, "args": ["app-load-error", name] }),
            );
        }
    }

    #[test]
    fn sends_both_fullscreen_values_to_the_app() {
        for on in [true, false] {
            let message = fullscreen(on);
            assert_eq!(
                serde_json::from_str::<Value>(&message).unwrap(),
                json!({ "id": 1, "args": ["win-set-visibility", { "fullscreen": on }] }),
            );
            assert_eq!(
                page::read(&message),
                Some(page::FromPage::Call {
                    name: "win-set-visibility".into(),
                    value: Some(json!({ "fullscreen": on })),
                }),
            );
        }
    }

    #[test]
    fn sends_media_keys_in_the_pages_transport_envelope() {
        let message = media_key("next-track");
        assert_eq!(
            serde_json::from_str::<Value>(&message).unwrap(),
            json!({ "id": 1, "object": "transport", "type": 1, "args": ["media-key", "next-track"] }),
        );
    }
}
