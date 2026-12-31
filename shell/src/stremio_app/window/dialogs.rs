//! Opens the three file pickers and turns their selections into page replies.

use std::{
    cell::Cell,
    path::{Path, PathBuf},
};

use native_windows_gui as nwg;
use url::Url;

use super::MainWindow;
use crate::stremio_app::{
    page, player_file,
    requests::{lock, Work, MPV_SELECTED},
    texts::text,
};

const CACHE_SELECTED: &str = "cache-directory-selected";

#[derive(Default)]
pub(super) struct Dialogs {
    cache: Cell<bool>,
    mpv: Cell<bool>,
    sync: Cell<bool>,
}

struct Open<'a>(&'a Cell<bool>);

impl<'a> Open<'a> {
    fn begin(open: &'a Cell<bool>) -> Option<Self> {
        if open.replace(true) {
            None
        } else {
            Some(Self(open))
        }
    }
}

impl Drop for Open<'_> {
    fn drop(&mut self) {
        self.0.set(false);
    }
}

impl MainWindow {
    pub(super) fn cache_dialog(&self, request: page::FolderRequest) {
        let reply = |result| {
            self.send(page::path_chosen(
                CACHE_SELECTED,
                request.request_id,
                result,
            ))
        };
        if !self.is_cache_server(&request.server_url) {
            reply(Err(cache_server_only().into()));
            return;
        }
        let Some(_open) = Open::begin(&self.dialogs.cache) else {
            reply(Err(already_open().into()));
            return;
        };
        let result = pick(
            self.window.handle,
            nwg::FileDialogAction::OpenDirectory,
            text("Choose the cache folder", "اختر مجلد التخزين المؤقت"),
            request.directory.as_deref(),
            None,
        );
        reply(if self.is_cache_server(&request.server_url) {
            result
        } else {
            Err(cache_server_only().into())
        });
    }

    fn is_cache_server(&self, requested: &str) -> bool {
        matches_server(lock(&self.local_server).as_deref(), requested)
    }

    pub(super) fn mpv_dialog(&self, id: u64) {
        let fail = |error| self.send(page::path_chosen(MPV_SELECTED, id, Err(error)));
        let Some(_open) = Open::begin(&self.dialogs.mpv) else {
            fail(already_open().into());
            return;
        };
        let config = player_file::chosen_text();
        let folder = config
            .as_deref()
            .and_then(|path| Path::new(path).parent())
            .map(Path::to_owned)
            .or_else(|| dirs::config_dir().map(|folder| folder.join("mpv")));
        match pick(
            self.window.handle,
            nwg::FileDialogAction::Open,
            text("Choose the mpv configuration file", "اختر ملف إعدادات mpv"),
            folder.as_deref().and_then(Path::to_str),
            Some("mpv config(*.conf)|Any(*.*)"),
        ) {
            Ok(path) => {
                if let Some(workers) = self.workers.get() {
                    workers.send(Work::MpvConfig { id, path });
                }
            }
            Err(error) => fail(error),
        }
    }

    pub(super) fn sync_dialog(&self) {
        let Some(_open) = Open::begin(&self.dialogs.sync) else {
            return;
        };
        match pick(
            self.window.handle,
            nwg::FileDialogAction::OpenDirectory,
            text(
                "Choose a folder of your cloud",
                "اختر مجلدًا في خدمتك السحابية",
            ),
            None,
            None,
        ) {
            Ok(Some(path)) => {
                if let Some(workers) = self.workers.get() {
                    workers.send(Work::SyncChoose(PathBuf::from(path)));
                }
            }
            Ok(None) => self.send(page::sync_files(None, Ok(Vec::new()))),
            Err(error) => self.send(page::sync_files(None, Err(anyhow::Error::msg(error)))),
        }
    }
}

fn pick(
    owner: nwg::ControlHandle,
    action: nwg::FileDialogAction,
    title: &str,
    directory: Option<&str>,
    filters: Option<&str>,
) -> Result<Option<String>, String> {
    // A fresh dialog can still open when its suggested directory no longer exists.
    let mut dialog = nwg::FileDialog::default();
    nwg::FileDialog::builder()
        .action(action)
        .title(title)
        .build(&mut dialog)
        .map_err(|error| error.to_string())?;
    if let Some(filters) = filters {
        dialog
            .set_filters(filters)
            .map_err(|error| error.to_string())?;
    }
    if let Some(directory) = directory.filter(|directory| !directory.is_empty()) {
        dialog.set_default_folder(directory).ok();
    }
    if !dialog.run(Some(owner)) {
        return Ok(None);
    }
    dialog
        .get_selected_item()
        .map_err(|error| error.to_string())?
        .into_string()
        .map(Some)
        .map_err(|_| {
            text(
                "The name of this file or folder cannot be read.",
                "تعذّرت قراءة اسم هذا الملف أو المجلد.",
            )
            .into()
        })
}

fn matches_server(current: Option<&str>, requested: &str) -> bool {
    let Some(current) = current.and_then(|current| Url::parse(current).ok()) else {
        return false;
    };
    Url::parse(requested).is_ok_and(|requested| requested == current)
}

fn already_open() -> &'static str {
    text(
        "The window for choosing is already open.",
        "نافذة الاختيار مفتوحة بالفعل.",
    )
}

fn cache_server_only() -> &'static str {
    text(
        "Only the folder of the server on this computer can be chosen here.",
        "يمكنك هنا اختيار مجلد الخادم الذي يعمل على هذا الجهاز فقط.",
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_the_actual_server_address_for_the_cache_picker() {
        let server = Some("http://localhost:11470/");
        assert!(matches_server(server, "http://localhost:11470"));
        for other in [
            "http://localhost:11471/",
            "https://localhost:11470/",
            "http://localhost:11470/cache",
            "http://outside.test/",
            "bad",
        ] {
            assert!(!matches_server(server, other));
        }
        assert!(!matches_server(None, "http://localhost:11470/"));
    }

    #[test]
    fn rejects_reentry_until_the_same_picker_is_closed() {
        let dialogs = Dialogs::default();
        let first = Open::begin(&dialogs.cache).unwrap();
        assert!(Open::begin(&dialogs.cache).is_none());
        assert!(Open::begin(&dialogs.mpv).is_some());
        drop(first);
        assert!(Open::begin(&dialogs.cache).is_some());
    }
}
