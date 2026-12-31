//! Assembles the Windows UI and dispatches its notices and control events.

mod chrome;
mod dialogs;
mod media;
mod native;
mod page_start;
mod updates;

use std::{
    cell::{Cell, OnceCell, RefCell},
    ptr,
    rc::Rc,
};

use flume::{Receiver, Sender};
use native_windows_derive::NwgUi;
use native_windows_gui as nwg;
use nwg::NativeUi;
use winapi::shared::windef::HWND;

use super::{
    about::APP_NAME,
    ffmpeg, page,
    requests::{self, LocalServer, Queue, WindowRequest, Workers},
    single_instance::Listener,
    splash::SplashImage,
    start_watch::Event as WatchEvent,
    stremio_player::Player,
    stremio_server::{Restarts, StreamingServer},
    systray::{self, SystemTray},
    web_view::WebView,
    window_frame::WindowFrame,
    window_settings,
};
use crate::Options;

#[derive(Default, NwgUi)]
pub struct MainWindow {
    #[nwg_partial(parent: content)]
    player: Player,
    #[nwg_partial(parent: content)]
    web: WebView,
    #[nwg_partial(parent: window)]
    splash: SplashImage,
    #[nwg_partial(parent: window)]
    #[nwg_events(
        (icon, MousePressLeftUp): [MainWindow::show],
        (icon, OnContextMenu): [MainWindow::tray_menu],
        (show_window, OnMenuItemSelected): [MainWindow::toggle_visibility],
        (on_top, OnMenuItemSelected): [MainWindow::toggle_on_top],
        (exit, OnMenuItemSelected): [MainWindow::quit]
    )]
    tray: SystemTray,

    #[nwg_control(title: APP_NAME, icon: Some(&data.icon), flags: "MAIN_WINDOW")]
    #[nwg_events(
        OnWindowClose: [MainWindow::close(SELF, EVT_DATA)],
        OnPaint: [MainWindow::paint], OnResize: [MainWindow::resized],
        OnResizeEnd: [MainWindow::save_place], OnWindowMaximize: [MainWindow::maximized],
        OnWindowMinimize: [MainWindow::tell_state], OnWindowFocus: [MainWindow::tell_state],
        OnMinMaxInfo: [MainWindow::minimum(SELF, EVT_DATA)]
    )]
    window: nwg::Window,
    #[nwg_control(parent: window, flags: "VISIBLE|DISABLED", enabled: false)]
    content: nwg::Frame,
    #[nwg_control(parent: window)]
    #[nwg_events(OnNotice: [MainWindow::receive])]
    notice: nwg::Notice,
    #[nwg_control(parent: window)]
    #[nwg_events(OnNotice: [MainWindow::receive_server])]
    server_notice: nwg::Notice,

    icon: nwg::Icon,
    options: Options,
    ending: Cell<bool>,
    place: chrome::Placement,
    frame: RefCell<WindowFrame>,
    mini_size: Cell<bool>,
    visibility: Cell<Option<bool>>,
    inbox: OnceCell<Receiver<WindowRequest>>,
    queue: Rc<OnceCell<Queue>>,
    outgoing: OnceCell<Sender<String>>,
    workers: OnceCell<Workers>,
    command: RefCell<media::Pending>,
    page_start: page_start::PageStart,
    server: OnceCell<StreamingServer>,
    address: RefCell<Option<String>>,
    local_server: LocalServer,
    restarts: Restarts,
    losses: Restarts,
    dialogs: dialogs::Dialogs,
    update_ready: RefCell<Option<Sender<()>>>,
}

pub(crate) fn run(
    options: Options,
    listener: Option<Listener>,
    command: Option<String>,
) -> Result<(), nwg::NwgError> {
    let ui = MainWindow::build_ui(MainWindow {
        icon: systray::main_icon()?,
        options,
        ..Default::default()
    })?;
    let queue = ui.queue.clone();
    let _native = native::Hook::new(ui.window.handle, ui.content.handle, move || {
        if let Some(queue) = queue.get() {
            queue.push(WindowRequest::ScreensChanged);
        }
    })?;
    ui.start(listener, command)?;
    if !ui.ending.get() {
        nwg::dispatch_thread_events();
    }
    if !ui.ending.get() {
        ui.save_place();
    }
    window_settings::finish();
    Ok(())
}

impl MainWindow {
    fn start(
        &self,
        listener: Option<Listener>,
        command: Option<String>,
    ) -> Result<(), nwg::NwgError> {
        self.web.set_dev_tools(
            self.options.dev_tools || self.options.development || cfg!(debug_assertions),
        );
        self.restore_place();
        if !self.options.no_splash {
            self.splash.show(self.window.handle);
        }
        self.resized();
        if !self.options.start_hidden {
            self.show();
        }
        self.mark_tray();
        self.start_threads(listener, command)?;
        if self.options.development {
            self.open_page(None);
        } else {
            let wake = self.server_notice.sender();
            self.server
                .set(StreamingServer::new(move || wake.notice()))
                .ok();
            self.start_server();
        }
        Ok(())
    }

    fn start_threads(
        &self,
        listener: Option<Listener>,
        command: Option<String>,
    ) -> Result<(), nwg::NwgError> {
        let (outgoing, incoming) = self
            .web
            .channel
            .borrow_mut()
            .take()
            .ok_or_else(|| nwg::NwgError::control_create("The page channel is missing"))?;
        let (player, messages) = self
            .player
            .channel
            .borrow_mut()
            .take()
            .ok_or_else(|| nwg::NwgError::control_create("The player channel is missing"))?;
        let (send, inbox) = flume::unbounded();
        let queue = Queue {
            send,
            wake: self.notice.sender(),
        };
        self.inbox.set(inbox).ok();
        self.queue.set(queue.clone()).ok();
        self.outgoing.set(outgoing.clone()).ok();

        let update = requests::UpdateFile::default();
        let workers = Workers::start(
            outgoing.clone(),
            player.clone(),
            self.local_server.clone(),
            update.clone(),
            queue.clone(),
        )
        .map_err(thread_error)?;
        self.workers.set(workers.clone()).ok();
        requests::start(
            incoming,
            outgoing.clone(),
            player,
            self.player.mpv.clone(),
            queue.clone(),
            workers,
        )
        .map_err(thread_error)?;
        let page = outgoing.clone();
        requests::spawn("player messages", move || {
            for message in messages {
                if page.send(message).is_err() {
                    break;
                }
            }
        })
        .map_err(thread_error)?;
        if let Some(listener) = listener {
            media::listen(listener, queue);
        }
        if let Some(command) = command {
            self.command.borrow_mut().replace(command);
        }
        self.update_ready
            .replace(updates::start(&self.options, outgoing, update));
        Ok(())
    }

    fn receive(&self) {
        let Some(inbox) = self.inbox.get() else {
            return;
        };
        while !self.ending.get() {
            let Ok(request) = inbox.try_recv() else { break };
            match request {
                WindowRequest::Ready => self.page_ready(),
                WindowRequest::HideSplash => self.hide_splash(),
                WindowRequest::LoadFailed(error) => self.watch(WatchEvent::LoadFailed(error)),
                WindowRequest::PageLost { all } => self.page_lost(all),
                WindowRequest::ScreensChanged => self.frame.borrow().screens_changed(self.hwnd()),
                WindowRequest::AppError(value) => {
                    self.hide_splash();
                    eprintln!("App error: {value}");
                }
                WindowRequest::Quit => self.quit(),
                WindowRequest::Focus => self.show(),
                WindowRequest::FullScreen(on) => self.full_screen(on),
                WindowRequest::MiniPlayer(on) => self.mini_player(on),
                WindowRequest::Scale(scale) => self.web.set_interface_scale(scale),
                WindowRequest::CacheFolder(request) => self.cache_dialog(request),
                WindowRequest::MpvConfig(id) => self.mpv_dialog(id),
                WindowRequest::SyncFolder => self.sync_dialog(),
                WindowRequest::Open(command) => self.open_command(command),
                WindowRequest::MediaRead(number, reply) => self.media_read(number, reply),
                WindowRequest::Watch(event) => self.watch(event),
            }
        }
    }

    fn hwnd(&self) -> HWND {
        self.window.handle.hwnd().unwrap_or(ptr::null_mut())
    }

    fn send(&self, message: String) {
        if let Some(outgoing) = self.outgoing.get() {
            outgoing.send(message).ok();
        }
    }

    fn paint(&self) {
        if !self.splash.visible() {
            if let Some(content) = self.content.handle.hwnd() {
                self.web.fit_to_window(content);
            }
        }
    }

    fn hide_splash(&self) {
        self.splash.hide();
        self.paint();
    }

    fn quit(&self) {
        if !self.ending.replace(true) {
            self.save_place();
            nwg::stop_thread_dispatch();
        }
    }

    fn page_ready(&self) {
        if self.frame.borrow().is_mini_player() {
            self.mini_player(false);
        }
        self.watch(WatchEvent::Ready);
        self.hide_splash();
        self.send(page::window_visibility(true, 1, false));
        if let Some(ready) = self.update_ready.take() {
            ready.send(()).ok();
        }
        self.read_command();
        let missing = ffmpeg::missing();
        if !missing.is_empty() {
            eprintln!("Files of the app are missing: {}", missing.join(", "));
            self.send(page::message("files-missing", missing));
        }
    }
}

fn thread_error(error: std::io::Error) -> nwg::NwgError {
    nwg::NwgError::control_create(format!("Could not start a worker: {error}"))
}
