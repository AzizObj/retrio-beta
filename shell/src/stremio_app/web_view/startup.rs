//! Creates and configures the WebView2 controller before the first navigation.

use std::rc::{Rc, Weak};

use webview2::{check_hresult, Controller, Environment, Error, Result, WebView};
use webview2_sys::{Color, ICoreWebView2Settings3, MoveFocusReason};
use winapi::{
    shared::{
        windef::HWND,
        winerror::{E_NOINTERFACE, E_UNEXPECTED},
    },
    um::winuser::{GetAncestor, GetForegroundWindow, GA_ROOT},
};

use super::{bridge, keys, navigation, report, requests, script, window, State};
use crate::stremio_app::{dialog, local_webui, profile, texts};

const ARGUMENTS: &str = concat!(
    "--autoplay-policy=no-user-gesture-required ",
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection",
);

pub(super) struct Browser {
    pub(super) view: WebView,
    pub(super) controller: Controller,
}

impl Browser {
    fn new(controller: Controller) -> Result<Self> {
        let view = controller
            .get_webview()
            .inspect_err(|_| close(&controller))?;
        Ok(Self { view, controller })
    }

    pub(super) fn scale(&self, percent: u64) -> Result<()> {
        self.controller.put_zoom_factor(percent as f64 / 100.0)
    }
}

impl Drop for Browser {
    fn drop(&mut self) {
        close(&self.controller);
    }
}

fn close(controller: &Controller) {
    report("close the web view controller", controller.close());
}

pub(super) fn start(state: &Rc<State>, hwnd: HWND) {
    let profile = profile::folder();
    let mut builder = Environment::builder().with_additional_browser_arguments(ARGUMENTS);
    if let Some(folder) = profile.as_deref() {
        builder = builder.with_user_data_folder(folder);
    }
    let weak = Rc::downgrade(state);
    let result = builder.build(move |environment| {
        if let Some(state) = live(&weak) {
            require(
                hwnd,
                environment.and_then(|environment| create_controller(&state, hwnd, environment)),
            );
        }
        Ok(())
    });
    require(hwnd, result);
}

fn create_controller(state: &Rc<State>, hwnd: HWND, environment: Environment) -> Result<()> {
    let weak = Rc::downgrade(state);
    environment.create_controller(hwnd, move |controller| {
        if let Some(state) = live(&weak) {
            require(
                hwnd,
                controller.and_then(|controller| configure(&state, controller)),
            );
        } else if let Ok(controller) = controller {
            close(&controller);
        }
        Ok(())
    })
}

fn live(state: &Weak<State>) -> Option<Rc<State>> {
    state
        .upgrade()
        .filter(|state| !state.window.get().is_null())
}

fn configure(state: &Rc<State>, controller: Controller) -> Result<()> {
    let browser = Rc::new(Browser::new(controller)?);
    browser
        .controller
        .get_controller2()?
        .put_default_background_color(Color {
            a: 0,
            r: 255,
            g: 255,
            b: 255,
        })?;
    local_webui::map_host(&browser.view);
    configure_settings(&browser.view, state.dev_tools.get())?;
    navigation::bind(&browser.view, state)?;
    keys::bind(&browser.controller)?;
    requests::bind(&browser.view)?;
    state.browser.replace(Some(Rc::clone(&browser)));
    register_script(&browser.view, state)
}

fn configure_settings(view: &WebView, dev_tools: bool) -> Result<()> {
    let settings = view.get_settings()?;
    settings.put_is_status_bar_enabled(false)?;
    settings.put_are_dev_tools_enabled(dev_tools)?;
    settings.put_are_default_context_menus_enabled(true)?;
    settings.put_is_zoom_control_enabled(false)?;
    settings.put_is_built_in_error_page_enabled(false)?;
    settings.put_are_host_objects_allowed(false)?;
    settings.put_are_default_script_dialogs_enabled(false)?;
    settings.put_is_web_message_enabled(true)?;
    let settings = settings
        .as_inner()
        .get_interface::<dyn ICoreWebView2Settings3>()
        .ok_or_else(|| Error::new(E_NOINTERFACE))?;
    check_hresult(unsafe { settings.put_are_browser_accelerator_keys_enabled(0) })
}

pub(super) fn set_dev_tools(view: &WebView, on: bool) -> Result<()> {
    view.get_settings()?.put_are_dev_tools_enabled(on)
}

fn register_script(view: &WebView, state: &Rc<State>) -> Result<()> {
    let weak = Rc::downgrade(state);
    // The high-level wrapper only calls back into Rust when registration succeeds.
    script::on_document_created(view, bridge::SCRIPT, move |registered| {
        if let Some(state) = live(&weak) {
            require(state.window.get(), registered.and_then(|_| ready(&state)));
        }
    })
}

fn ready(state: &Rc<State>) -> Result<()> {
    let hwnd = state.window.get();
    let browser = state
        .browser
        .borrow()
        .clone()
        .ok_or_else(|| Error::new(E_UNEXPECTED))?;
    set_dev_tools(&browser.view, state.dev_tools.get())?;
    state.filter.update(&browser.view)?;
    if let Some(scale) = state.scale.get() {
        browser.scale(scale)?;
    }
    window::fit(&browser.controller, hwnd)?;
    browser.controller.put_is_visible(true)?;
    state.started.set(true);
    let top_level = unsafe { GetAncestor(hwnd, GA_ROOT) };
    if !top_level.is_null() && top_level == unsafe { GetForegroundWindow() } {
        report(
            "focus the web view",
            browser.controller.move_focus(MoveFocusReason::Programmatic),
        );
    }
    let navigation = state.navigation.load(state, &browser.view);
    if navigation.is_err() {
        state.receive(bridge::unknown_load_error());
    }
    report("open the initial web page", navigation);
    Ok(())
}

fn require(hwnd: HWND, result: Result<()>) {
    if let Err(error) = result {
        eprintln!("Cannot start WebView2: {error}");
        dialog::error(
            Some(hwnd),
            texts::text(
                "The app needs Microsoft Edge WebView2, and could not start it. Install \"WebView2 Runtime\" from Microsoft, then open the app again.",
                "يحتاج التطبيق إلى Microsoft Edge WebView2 ولم يتمكن من تشغيله. ثبّت WebView2 Runtime من موقع Microsoft ثم افتح التطبيق من جديد.",
            ),
        );
        std::process::exit(1);
    }
}
