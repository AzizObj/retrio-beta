//! Runs requests that can wait on disk, another program, or the network.

use std::{
    io,
    os::windows::process::CommandExt,
    path::PathBuf,
    process::{Command, Stdio},
};

use flume::Sender;
use serde_json::{json, Value};
use winapi::um::winbase::{CREATE_BREAKAWAY_FROM_JOB, CREATE_NO_WINDOW};

use super::{lock, spawn, LocalServer, Queue, UpdateFile, WindowRequest};
use crate::stremio_app::{
    dialog, external_link, external_player, log, page, player_file, secrets,
    stremio_server::engine::with_key, subtitle_font, sync_folder, texts,
};

pub(in crate::stremio_app) const MPV_SELECTED: &str = "mpv-config-selected";

pub(in crate::stremio_app) enum Work {
    Hello,
    Language(String),
    OpenExternal(String),
    OpenLicenses,
    PlayExternal(String),
    ReadLog,
    WebError(String),
    Unsupported(String),
    ReadOpenAddress(String),
    MpvConfig { id: u64, path: Option<String> },
    SyncChoose(PathBuf),
    SyncRead,
    SyncSave(sync_folder::SaveRequest),
    SyncLeave,
    ReadSecret(String),
    SaveSecret(page::SecretRequest),
    SubtitleFont(Option<Value>),
    SetUpUpdate,
}

#[derive(Clone)]
pub(in crate::stremio_app) struct Workers {
    settings: Sender<Work>,
    sync: Sender<Work>,
    update: Sender<Work>,
}

impl Workers {
    pub fn start(
        page: Sender<String>,
        player: Sender<String>,
        local_server: LocalServer,
        update_file: UpdateFile,
        window: Queue,
    ) -> io::Result<Self> {
        let (settings, requests) = flume::unbounded();
        let replies = page.clone();
        spawn("page settings", move || {
            for work in requests {
                settings_work(work, &replies, &player, &local_server);
            }
        })?;
        let (sync, requests) = flume::unbounded();
        spawn("sync folder", move || {
            for work in requests {
                sync_work(work, &page);
            }
        })?;
        let (update, requests) = flume::unbounded();
        spawn("update installer", move || {
            for _ in requests {
                install(&update_file, &window);
            }
        })?;
        Ok(Self {
            settings,
            sync,
            update,
        })
    }

    pub fn send(&self, work: Work) {
        let lane = match work {
            Work::OpenExternal(_) | Work::OpenLicenses | Work::PlayExternal(_) => {
                if let Err(error) = spawn("open externally", move || open(work)) {
                    eprintln!("Could not start an external request: {error}");
                }
                return;
            }
            Work::SyncChoose(_) | Work::SyncRead | Work::SyncSave(_) | Work::SyncLeave => {
                &self.sync
            }
            Work::SetUpUpdate => &self.update,
            _ => &self.settings,
        };
        lane.send(work).ok();
    }
}

fn open(work: Work) {
    match work {
        Work::OpenExternal(address) => external_link::open(&address),
        Work::OpenLicenses => external_link::open_licenses(),
        Work::PlayExternal(input) => {
            if let Err(error) = external_player::play(&input) {
                eprintln!("Could not play externally: {error}");
            }
        }
        _ => {}
    }
}

fn settings_work(
    work: Work,
    outgoing: &Sender<String>,
    player: &Sender<String>,
    server: &LocalServer,
) {
    let reply = match work {
        Work::Hello => {
            let server = lock(server).clone();
            page::hello(server.as_deref(), player_file::chosen_text().as_deref())
        }
        Work::ReadLog => log_reply(log::last_lines()),
        Work::ReadOpenAddress(address) => page::open_address(&address, &with_key(&address)),
        Work::MpvConfig { id, path } => {
            let result = path.as_deref().map_or(Ok(()), player_file::choose);
            page::path_chosen(
                MPV_SELECTED,
                id,
                result
                    .map(|()| player_file::chosen_text())
                    .map_err(|e| e.to_string()),
            )
        }
        Work::ReadSecret(name) => page::secret(&name, secrets::read(&name).as_deref()),
        Work::SaveSecret(request) => {
            if let Err(error) = secrets::save(&request.name, request.value.as_deref()) {
                let name = request.name.replace(['\r', '\n'], " ");
                eprintln!("Could not save secret {name}: {error}");
            }
            page::secret(&request.name, secrets::read(&request.name).as_deref())
        }
        Work::Language(language) => return texts::set_language(&language),
        Work::WebError(detail) => {
            return eprintln!("Web error: {}", detail.replace(['\r', '\n'], " "))
        }
        Work::Unsupported(name) => {
            return eprintln!("Unsupported command {}", name.replace(['\r', '\n'], " "))
        }
        Work::SubtitleFont(value) => return set_font(player, value.as_ref()),
        _ => return,
    };
    outgoing.send(reply).ok();
}

fn log_reply(lines: String) -> String {
    page::message("log", lines)
}

fn set_font(player: &Sender<String>, value: Option<&Value>) {
    match subtitle_font::select(value) {
        Ok((folder, name)) => {
            for command in font_commands(folder, name) {
                player.send(command).ok();
            }
        }
        Err(error) => eprintln!("Could not select the subtitle font: {error}"),
    }
}

fn font_commands(folder: String, name: String) -> [String; 2] {
    [
        json!(["mpv-set-prop", ["sub-fonts-dir", folder]]).to_string(),
        json!(["mpv-set-prop", ["sub-font", name]]).to_string(),
    ]
}

fn sync_work(work: Work, outgoing: &Sender<String>) {
    let reply = match work {
        Work::SyncChoose(path) => match sync_folder::choose(&path) {
            Ok(folder) => page::sync_files(Some(&folder), sync_folder::read(&folder)),
            Err(error) => page::sync_files(None, Err(error)),
        },
        Work::SyncRead => match sync_folder::chosen() {
            Some(folder) => page::sync_files(Some(&folder), sync_folder::read(&folder)),
            None => page::sync_files(None, Ok(Vec::new())),
        },
        Work::SyncSave(request) => {
            let result = sync_folder::chosen()
                .ok_or_else(|| anyhow::anyhow!("no folder was chosen"))
                .and_then(|folder| sync_folder::save(&folder, &request));
            page::sync_saved(result)
        }
        Work::SyncLeave => {
            if let Err(error) = sync_folder::leave() {
                eprintln!("Could not leave the sync folder: {error}");
            }
            return;
        }
        _ => return,
    };
    outgoing.send(reply).ok();
}

fn install(update: &UpdateFile, window: &Queue) {
    let file = lock(update).take();
    let Some(file) = file else {
        eprintln!("No update installer is ready.");
        return;
    };
    let result = Command::new(&file)
        .args([
            "/SILENT",
            "/NOCANCEL",
            "/FORCECLOSEAPPLICATIONS",
            "/MERGETASKS=runapp",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_BREAKAWAY_FROM_JOB | CREATE_NO_WINDOW)
        .spawn();
    match result {
        Ok(_) => {
            window.push(WindowRequest::Quit);
        }
        Err(error) => {
            *lock(update) = Some(file);
            eprintln!("Could not start the update installer: {error}");
            dialog::error(
                None,
                texts::text(
                    "The new version could not be started. Another program, like an antivirus, may be holding it back.",
                    "تعذّر تشغيل الإصدار الجديد. قد يكون برنامج آخر يمنعه، مثل مضاد الفيروسات.",
                ),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn log_reply_uses_the_page_message() {
        assert_eq!(
            log_reply("first\nsecond".into()),
            page::message("log", "first\nsecond")
        );
    }

    #[test]
    fn sets_the_subtitle_font_directory_before_its_name() {
        assert_eq!(
            font_commands("folder".into(), "font".into()),
            [
                r#"["mpv-set-prop",["sub-fonts-dir","folder"]]"#,
                r#"["mpv-set-prop",["sub-font","font"]]"#,
            ]
        );
    }
}
