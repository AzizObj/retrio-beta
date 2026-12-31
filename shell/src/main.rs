//! Starts the Windows shell or forwards a command to its existing instance.

#![cfg_attr(all(not(debug_assertions), not(test)), windows_subsystem = "windows")]

macro_rules! eprintln {
    ($($arg:tt)*) => {
        $crate::stremio_app::log::write(format_args!($($arg)*))
    };
}

mod stremio_app;

use std::{path::Path, process::ExitCode};

use clap::Parser;
use native_windows_gui as nwg;
use stremio_app::{
    about::{APP_NAME, PIPE},
    dialog, folders,
    limits::{HANDOFF_ATTEMPTS, HANDOFF_INTERVAL},
    log, open_media,
    single_instance::{self, SingleInstance},
    texts, window,
};

#[derive(Parser, Default)]
#[command(name = APP_NAME, version)]
pub(crate) struct Options {
    /// A link or file to open.
    command: Option<String>,
    /// Start in the system tray with the window hidden.
    #[arg(long)]
    start_hidden: bool,
    /// Skip the splash picture.
    #[arg(long)]
    no_splash: bool,
    /// Enable the web page's developer tools.
    #[arg(long)]
    dev_tools: bool,
    /// Use the development page and skip the streaming server.
    #[arg(long)]
    development: bool,
    /// Use this web page address.
    #[arg(long, value_name = "ADDRESS")]
    webui_url: Option<String>,
    /// Check this address for updates.
    #[arg(long, value_name = "ADDRESS")]
    autoupdater_endpoint: Option<String>,
    /// Offer the newest update even if this version is already installed.
    #[arg(long)]
    force_update: bool,
}

fn main() -> ExitCode {
    nwg::enable_visual_styles();
    let mut options = Options::parse();
    let command = options
        .command
        .take()
        .filter(|command| !command.is_empty())
        .map(open_media::to_address)
        .filter(|address| !address.is_empty());
    let pipe = format!("{PIPE}{}", whoami::username());
    let (listener, unavailable) = match single_instance::acquire(
        Path::new(&pipe),
        command.as_deref().unwrap_or_default().as_bytes(),
        HANDOFF_ATTEMPTS,
        HANDOFF_INTERVAL,
    ) {
        SingleInstance::Forwarded => return ExitCode::SUCCESS,
        SingleInstance::Primary(listener) => (Some(listener), None),
        // Two copies would write to the same files.
        SingleInstance::Taken => {
            texts::start();
            dialog::error(
                None,
                texts::text(
                    "The app is open already, and it does not answer. Close it, then open it again.",
                    "التطبيق مفتوح بالفعل ولا يستجيب. أغلقه ثم افتحه مرة أخرى.",
                ),
            );
            return ExitCode::FAILURE;
        }
        SingleInstance::Unavailable(error) => (None, Some(error)),
    };

    log::start();
    if let Some(error) = unavailable {
        eprintln!("Could not coordinate with other copies: {error}");
    }
    texts::start();
    if listener.is_some() {
        folders::clear_temporary();
    }
    match nwg::init().and_then(|()| window::run(options, listener, command)) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("Could not start the app: {error}");
            dialog::error(
                None,
                texts::text(
                    "The app could not start. Install it again.",
                    "تعذّر تشغيل التطبيق. أعد تثبيته.",
                ),
            );
            ExitCode::FAILURE
        }
    }
}
