//! Who this app is, and where its newer versions come from.

use std::time::Duration;

/// The name that people read. The folders of the app keep an older one: see `folders.rs`.
pub const APP_NAME: &str = "Retrio";
// Older copies forward commands to this pipe name too.
pub const PIPE: &str = "//./pipe/stremio-noir.";
pub const UPDATE_INTERVAL: Duration = Duration::from_secs(12 * 60 * 60);
/// After no answer, or a setup that did not come whole.
pub const UPDATE_RETRY: Duration = Duration::from_secs(30 * 60);
/// The addresses that describe the newest version, with commas between them. They are given when the app is built, and
/// without them the app never asks for one.
pub const UPDATE_ENDPOINT: Option<&str> = option_env!("NOIR_UPDATE_ENDPOINT");
/// Only an update that was signed with the other half of one of these keys is installed. `setup/sign-update.js` makes both.
pub const UPDATE_KEY: Option<&str> = option_env!("NOIR_UPDATE_KEY");
