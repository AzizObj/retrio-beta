//! Serves the web UI bundled next to the executable, without a local web server.

use super::folders;
use std::{env, path::PathBuf};
use webview2::check_hresult;
use webview2_sys::{HostResourceAccessKind, ICoreWebView2_3};

/// Exists only inside the web view of this app. No website can ever have a name that ends like this one.
const HOST: &str = "retrio.example";
/// The name before that one. The web view keeps the sign-in, the library and the choices of a person under the name of
/// the page, so a computer that has them there stays with it.
const OLD_HOST: &str = "my-build.strem.io";
const FOLDER: &str = "webui";

pub fn folder() -> Option<PathBuf> {
    let folder = env::current_exe().ok()?.parent()?.join(FOLDER);
    folder.join("index.html").is_file().then_some(folder)
}

pub fn endpoint() -> Option<String> {
    folder().map(|_| format!("https://{}/index.html", host()))
}

fn host() -> &'static str {
    if folders::have_an_old_name() {
        OLD_HOST
    } else {
        HOST
    }
}

pub fn map_host(webview: &webview2::WebView) {
    let Some(folder) = folder() else { return };
    let Some(webview) = webview.as_inner().get_interface::<dyn ICoreWebView2_3>() else {
        eprintln!("This WebView2 runtime cannot open the bundled web UI");
        return;
    };
    let wide = |text: &str| text.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
    let host = wide(host());
    let folder = wide(&folder.to_string_lossy());
    if let Err(error) = check_hresult(unsafe {
        webview.set_virtual_host_name_to_folder_mapping(
            host.as_ptr(),
            folder.as_ptr(),
            HostResourceAccessKind::DenyCors,
        )
    }) {
        eprintln!("Cannot map the bundled web UI: {error}");
    }
}
