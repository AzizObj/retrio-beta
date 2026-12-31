//! Hosts the WebView2 page and connects it to the shell.

mod bridge;
mod keys;
mod mail;
mod navigation;
mod requests;
mod script;
mod startup;
mod window;

use std::{
    cell::{Cell, RefCell},
    ptr,
    rc::Rc,
};

use flume::Sender;
use native_windows_gui as nwg;
use url::Url;
use webview2::{Error, Result};
use winapi::shared::{windef::HWND, winerror::E_INVALIDARG};

use super::page;

#[derive(Default)]
pub struct WebView {
    host: Option<window::Host>,
    pub channel: page::Channel,
    state: Rc<State>,
}

#[derive(Default)]
struct State {
    window: Cell<HWND>,
    browser: RefCell<Option<Rc<startup::Browser>>>,
    started: Cell<bool>,
    dev_tools: Cell<bool>,
    scale: Cell<Option<u64>>,
    navigation: navigation::Navigation,
    filter: requests::Filter,
    to_page: RefCell<Option<Sender<String>>>,
    from_page: RefCell<Option<Sender<String>>>,
    outgoing: mail::Outbox,
    flushing: Cell<bool>,
}

impl WebView {
    pub fn set_dev_tools(&self, on: bool) {
        self.state.dev_tools.set(on);
        if let Some(browser) = self.state.browser() {
            report(
                "change developer tools",
                startup::set_dev_tools(&browser.view, on),
            );
        }
    }

    pub fn navigate(&self, address: String) -> Result<()> {
        let address = Url::parse(&address).map_err(|_| Error::new(E_INVALIDARG))?;
        if !matches!(address.scheme(), "http" | "https") {
            return Err(Error::new(E_INVALIDARG));
        }
        self.state.navigation.set_address(address);
        self.retry()
    }

    pub fn retry(&self) -> Result<()> {
        if let Some(browser) = self.state.browser() {
            self.state.navigation.load(&self.state, &browser.view)?;
        }
        Ok(())
    }

    /// The address of the page that is open.
    pub fn source(&self) -> Option<String> {
        self.state.browser()?.view.get_source().ok()
    }

    /// Opens the page again where it was.
    pub fn reload(&self) -> Result<()> {
        self.state
            .browser()
            .map_or(Ok(()), |browser| browser.view.reload())
    }

    /// Starts with a new Edge, at the address of the last `navigate`.
    pub fn restart(&self) {
        self.state.started.set(false);
        drop(self.state.browser.take());
        self.state.filter.forget();
        let window = self.state.window.get();
        if !window.is_null() {
            startup::start(&self.state, window);
        }
    }

    pub fn watch_engine(&self) -> Result<()> {
        if let Some(browser) = self.state.browser() {
            self.state.filter.update(&browser.view)?;
        }
        Ok(())
    }

    pub fn set_interface_scale(&self, percent: u64) {
        if percent == 0 {
            eprintln!("Cannot set the web view scale to zero.");
            return;
        }
        self.state.scale.set(Some(percent));
        if let Some(browser) = self.state.browser() {
            report("set the interface scale", browser.scale(percent));
        }
    }

    pub fn fit_to_window(&self, window: HWND) {
        if let Some(browser) = self.state.browser() {
            report(
                "fit the web view to the window",
                window::fit(&browser.controller, window),
            );
        }
    }
}

impl nwg::PartialUi for WebView {
    fn build_partial<W: Into<nwg::ControlHandle>>(
        data: &mut Self,
        parent: Option<W>,
    ) -> std::result::Result<(), nwg::NwgError> {
        if data.host.is_some() {
            return Err(nwg::NwgError::control_create(
                "The web view is already attached",
            ));
        }
        let parent = parent
            .map(Into::into)
            .ok_or_else(|| nwg::NwgError::no_parent("WebView"))?;
        let hwnd = parent
            .hwnd()
            .ok_or_else(|| nwg::NwgError::control_create("The web view needs a parent window"))?;
        let (to_page, outgoing) = flume::unbounded();
        let (from_page, incoming) = flume::unbounded();
        data.host = Some(window::Host::new(parent, outgoing, &data.state)?);
        data.state.window.set(hwnd);
        data.state.to_page.replace(Some(to_page.clone()));
        data.state.from_page.replace(Some(from_page));
        data.channel.replace(Some((to_page, incoming)));
        startup::start(&data.state, hwnd);
        Ok(())
    }

    fn process_event(&self, event: nwg::Event, _: &nwg::EventData, handle: nwg::ControlHandle) {
        if event == nwg::Event::OnNotice
            && self
                .host
                .as_ref()
                .is_some_and(|host| host.is_notice(handle))
        {
            self.state.outgoing.acknowledge();
            self.state.flush();
        }
    }
}

impl State {
    fn browser(&self) -> Option<Rc<startup::Browser>> {
        self.started
            .get()
            .then(|| self.browser.borrow().clone())
            .flatten()
    }

    fn close(&self) {
        self.window.set(ptr::null_mut());
        self.started.set(false);
        let browser = self.browser.take();
        drop(browser);
    }

    fn receive(&self, text: String) {
        if let Some(sender) = self.from_page.borrow().as_ref() {
            let _ = sender.send(text);
        }
    }

    fn send(&self, text: String) {
        if let Some(sender) = self.to_page.borrow().as_ref() {
            let _ = sender.send(text);
        }
    }

    fn flush(&self) {
        if self.flushing.replace(true) {
            return;
        }
        if let Some(browser) = self.browser() {
            report(
                "post a message to the page",
                self.post_waiting(&browser.view),
            );
        }
        self.flushing.set(false);
    }

    fn post_waiting(&self, view: &webview2::WebView) -> Result<()> {
        if !self.navigation.can_post() || !self.navigation.allows(&view.get_source()?) {
            return Ok(());
        }
        while !self.window.get().is_null() && self.navigation.can_post() {
            let Some(text) = self.outgoing.pop() else {
                break;
            };
            if let Err(error) = view.post_web_message_as_string(&text) {
                self.outgoing.put_back(text);
                return Err(error);
            }
        }
        Ok(())
    }
}

fn report(action: &str, result: Result<()>) {
    if let Err(error) = result {
        eprintln!("Cannot {action}: {error}");
    }
}
