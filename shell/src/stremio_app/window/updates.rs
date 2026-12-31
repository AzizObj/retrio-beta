//! Checks for an installer after the first page readiness signal.

use flume::Sender;
use serde_json::Value;
use std::{thread, time::Duration};
use url::Url;

use crate::{
    stremio_app::{
        about::{UPDATE_ENDPOINT, UPDATE_INTERVAL, UPDATE_KEY, UPDATE_RETRY},
        page,
        requests::{lock, spawn, UpdateFile},
        stremio_player,
        updater::{self, Source},
    },
    Options,
};

pub(super) fn start(
    options: &Options,
    page: Sender<String>,
    update: UpdateFile,
) -> Option<Sender<()>> {
    let addresses = options
        .autoupdater_endpoint
        .as_deref()
        .or(UPDATE_ENDPOINT)?;
    let source = Source {
        endpoints: list(addresses).flat_map(Url::parse).collect(),
        keys: list(UPDATE_KEY?).map(str::to_owned).collect(),
        is_forced: options.force_update,
    };
    if source.endpoints.is_empty() || source.keys.is_empty() {
        eprintln!("There is no address or no key for updates.");
        return None;
    }
    let (ready, signal) = flume::bounded(1);
    let started = spawn("check for updates", move || {
        if signal.recv().is_err() {
            return;
        }
        while !page.is_disconnected() {
            let pause = match updater::find(&source, &wait_for_the_film) {
                Ok(Some(found)) => {
                    eprintln!("Update {} is ready.", found.version);
                    *lock(&update) = Some(found.file);
                    page.send(page::message("autoupdater-show-notif", Value::Null))
                        .ok();
                    break;
                }
                Ok(None) => UPDATE_INTERVAL,
                Err(error) => {
                    eprintln!(
                        "Could not check for updates: {}",
                        error.to_string().replace(['\r', '\n'], " ")
                    );
                    UPDATE_RETRY
                }
            };
            thread::sleep(pause);
        }
    });
    if let Err(error) = started {
        eprintln!("Could not start the update checker: {error}");
        return None;
    }
    Some(ready)
}

fn list(text: &str) -> impl Iterator<Item = &str> {
    text.split(',')
        .map(str::trim)
        .filter(|part| !part.is_empty())
}

/// The setup is big, and nothing may take the internet away from somebody who watches.
fn wait_for_the_film() {
    while stremio_player::is_open() {
        thread::sleep(Duration::from_secs(2));
    }
}
