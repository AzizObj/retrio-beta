//! Keeps navigation and incoming page messages inside the app's chosen origin.

use std::{
    cell::{Cell, RefCell},
    rc::Rc,
};

use url::{Origin, Position, Url};
use webview2::{
    check_hresult, Error, NavigationCompletedEventArgs, NavigationStartingEventArgs,
    PermissionRequestedEventArgs, Result, WebView,
};
use webview2_sys::{
    ICoreWebView2NavigationCompletedEventArgs, ICoreWebView2PermissionRequestedEventArgs,
    ICoreWebView2ProcessFailedEventArgs, PermissionKind, PermissionState, ProcessFailedKind,
    WebErrorStatus,
};
use winapi::shared::winerror::E_FAIL;

use super::{bridge, report, script, State};
use crate::stremio_app::external_link;

// PermissionKind::ClipboardRead, as the number that the runtime gives.
const CLIPBOARD_READ: u32 = 6;

// ProcessFailedKind, in the same way. Edge starts its other helpers again by itself.
const BROWSER_EXITED: u32 = 0;
const PAGE_EXITED: u32 = 1;

#[derive(Default)]
pub(super) struct Navigation {
    target: RefCell<Option<Url>>,
    revision: Cell<u64>,
    pending: Cell<Option<u64>>,
    document_ready: Cell<bool>,
}

impl Navigation {
    pub(super) fn set_address(&self, address: Url) {
        self.target.replace(Some(address));
    }

    pub(super) fn allows(&self, address: &str) -> bool {
        allows(
            self.target.borrow().as_ref().map(Url::origin).as_ref(),
            address,
        )
    }

    /// The page looks for the link that the person copied, and Edge would ask in its own window and
    /// its own words. Everything else keeps the answer of Edge.
    fn may_read_clipboard(&self, kind: u32, address: &str) -> bool {
        kind == CLIPBOARD_READ && self.allows(address)
    }

    pub(super) fn can_post(&self) -> bool {
        self.pending.get().is_none() && self.document_ready.get()
    }

    fn starts(&self, id: u64) {
        self.pending.set(Some(id));
    }

    fn content_loading(&self, id: u64) {
        if self.pending.get() == Some(id) {
            self.document_ready.set(false);
        }
    }

    pub(super) fn lost(&self) {
        self.pending.set(None);
        self.document_ready.set(false);
    }

    fn completes(&self, id: u64, failure: Option<u32>) -> bool {
        if self.pending.get() != Some(id) {
            return false;
        }
        self.pending.set(None);
        if failure != Some(bridge::CANCELED) {
            self.document_ready.set(failure.is_none());
        }
        true
    }

    pub(super) fn load(&self, state: &Rc<State>, view: &WebView) -> Result<()> {
        let Some(target) = self.target.borrow().clone() else {
            return Ok(());
        };
        let revision = self.revision.get().wrapping_add(1);
        self.revision.set(revision);
        let source = view.get_source()?;
        match load_kind(&source, &target) {
            Load::Reload => view.reload(),
            Load::Navigate => view.navigate(target.as_str()),
            Load::Fragment => {
                let weak = Rc::downgrade(state);
                script::execute(view, &fragment_script(&target), move |result| {
                    let Some(state) = weak
                        .upgrade()
                        .filter(|state| state.navigation.revision.get() == revision)
                    else {
                        return;
                    };
                    if let Some(browser) = state.browser() {
                        let reloaded = reload_fragment(&browser.view, &target, result);
                        if reloaded.is_err() {
                            state.receive(bridge::unknown_load_error());
                        }
                        report("reload the page after changing its fragment", reloaded);
                    }
                })
            }
        }
    }
}

fn reload_fragment(view: &WebView, target: &Url, result: Result<String>) -> Result<()> {
    match load_kind(&view.get_source()?, target) {
        Load::Reload => view.reload(),
        Load::Navigate => view.navigate(target.as_str()),
        Load::Fragment if result? == "true" => view.reload(),
        Load::Fragment => Err(Error::new(E_FAIL)),
    }
}

#[derive(Debug, PartialEq)]
enum Load {
    Reload,
    Fragment,
    Navigate,
}

fn load_kind(source: &str, target: &Url) -> Load {
    let Ok(source) = Url::parse(source) else {
        return Load::Navigate;
    };
    if source == *target {
        Load::Reload
    } else if source[..Position::AfterQuery] == target[..Position::AfterQuery] {
        Load::Fragment
    } else {
        Load::Navigate
    }
}

fn fragment_script(target: &Url) -> String {
    let base = serde_json::json!(&target[..Position::AfterQuery]);
    let target = serde_json::json!(target.as_str());
    format!(
        "(() => {{
            if (location.href.split('#', 1)[0] !== {base}) return false;
            history.replaceState(history.state, '', {target});
            return true;
        }})()"
    )
}

pub(super) fn origin(address: &str) -> Option<Origin> {
    let url = Url::parse(address).ok()?;
    matches!(url.scheme(), "http" | "https").then(|| url.origin())
}

fn allows(wanted: Option<&Origin>, address: &str) -> bool {
    wanted.is_some_and(|wanted| origin(address).as_ref() == Some(wanted))
}

fn check_navigation(state: &State, args: &NavigationStartingEventArgs) -> Result<bool> {
    let address = match args.get_uri() {
        Ok(address) => address,
        Err(error) => {
            args.put_cancel(true)?;
            return Err(error);
        }
    };
    if state.navigation.allows(&address) {
        return Ok(true);
    }
    args.put_cancel(true)?;
    external_link::open(&address);
    Ok(false)
}

pub(super) fn bind(view: &WebView, state: &Rc<State>) -> Result<()> {
    let weak = Rc::downgrade(state);
    view.add_navigation_starting(move |_, args| {
        if let Some(state) = weak.upgrade() {
            if check_navigation(&state, &args)? {
                state.navigation.starts(args.get_navigation_id()?);
            }
            Ok(())
        } else {
            args.put_cancel(true)
        }
    })?;
    view.add_new_window_requested(|_, args| {
        args.put_handled(true)?;
        external_link::open(&args.get_uri()?);
        Ok(())
    })?;
    let weak = Rc::downgrade(state);
    view.add_permission_requested(move |_, args| {
        let Some(state) = weak.upgrade() else {
            return Ok(());
        };
        if state
            .navigation
            .may_read_clipboard(permission_kind(&args)?, &args.get_uri()?)
        {
            args.put_state(PermissionState::Allow)?;
        }
        Ok(())
    })?;
    bind_messages(view, state)?;
    bind_loss(view, state)?;
    bind_completion(view, state)
}

fn bind_loss(view: &WebView, state: &Rc<State>) -> Result<()> {
    let weak = Rc::downgrade(state);
    view.add_process_failed(move |_, args| {
        let mut kind = 0u32;
        let output = std::ptr::from_mut(&mut kind).cast::<ProcessFailedKind>();
        check_hresult(unsafe { args.as_inner().get_process_failed_kind(output) })?;
        eprintln!("A process of WebView2 failed: kind {kind}");
        if let Some(state) = weak.upgrade() {
            if matches!(kind, BROWSER_EXITED | PAGE_EXITED) {
                state.navigation.lost();
                state.receive(bridge::stop_player());
                state.receive(bridge::page_lost(kind == BROWSER_EXITED));
            }
        }
        Ok(())
    })?;
    Ok(())
}

fn permission_kind(args: &PermissionRequestedEventArgs) -> Result<u32> {
    let mut kind = 0u32;
    // New runtimes can ask for kinds outside the Rust binding's closed enum.
    let output = std::ptr::from_mut(&mut kind).cast::<PermissionKind>();
    check_hresult(unsafe { args.as_inner().get_permission_kind(output) })?;
    Ok(kind)
}

fn bind_completion(view: &WebView, state: &Rc<State>) -> Result<()> {
    let weak = Rc::downgrade(state);
    view.add_content_loading(move |_, args| {
        if let Some(state) = weak.upgrade() {
            state.navigation.content_loading(args.get_navigation_id()?);
        }
        Ok(())
    })?;
    let weak = Rc::downgrade(state);
    view.add_navigation_completed(move |_, args| {
        if let Some(state) = weak.upgrade() {
            let failure = if args.get_is_success()? {
                None
            } else {
                Some(error_status(&args)?)
            };
            if state
                .navigation
                .completes(args.get_navigation_id()?, failure)
            {
                if let Some(text) = failure.and_then(bridge::load_error) {
                    state.receive(text);
                }
                state.flush();
            }
        }
        Ok(())
    })?;
    Ok(())
}

fn error_status(args: &NavigationCompletedEventArgs) -> Result<u32> {
    let mut status = 0u32;
    // New runtimes can return codes outside the Rust binding's closed enum.
    let output = std::ptr::from_mut(&mut status).cast::<WebErrorStatus>();
    check_hresult(unsafe { args.as_inner().get_web_error_status(output) })?;
    Ok(status)
}

fn bind_messages(view: &WebView, state: &Rc<State>) -> Result<()> {
    let weak = Rc::downgrade(state);
    view.add_web_message_received(move |_, args| {
        if let Some(state) = weak.upgrade() {
            let source = args.get_source()?;
            if state.navigation.allows(&source) {
                state.receive(args.try_get_web_message_as_string()?);
            } else {
                let origin = origin(&source)
                    .map_or_else(|| "null".into(), |origin| origin.ascii_serialization());
                eprintln!("Ignored a web message from origin {origin}");
            }
        }
        Ok(())
    })?;
    let weak = Rc::downgrade(state);
    view.add_contains_full_screen_element_changed(move |view| {
        if let Some(state) = weak.upgrade() {
            state.receive(bridge::fullscreen(view.get_contains_full_screen_element()?));
        }
        Ok(())
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_scheme_host_and_effective_port() {
        let nav = Navigation::default();
        assert!(!nav.allows("https://ui.example/"));
        nav.set_address(Url::parse("https://UI.example:443/index.html").unwrap());
        for address in [
            "https://ui.example",
            "https://ui.example:443/other?q=1#page",
        ] {
            assert!(nav.allows(address));
        }
        for address in [
            "https://other.example/",
            "https://ui.example.evil.example/",
            "https://ui.example:444/",
            "http://ui.example/",
            "file:///C:/index.html",
            "not an address",
            "https://ui.example@evil.example/",
            "blob:https://ui.example/id",
        ] {
            assert!(!nav.allows(address), "{}", address);
        }
        nav.set_address(Url::parse("http://127.0.0.1:11470/").unwrap());
        assert!(nav.allows("http://127.0.0.1:11470/a"));
        assert!(!nav.allows("http://localhost:11470/a"));
    }

    #[test]
    fn lets_only_the_own_page_read_the_clipboard_and_nothing_more() {
        let nav = Navigation::default();
        assert!(!nav.may_read_clipboard(CLIPBOARD_READ, "https://ui.example/"));
        nav.set_address(Url::parse("https://ui.example/index.html").unwrap());
        assert!(nav.may_read_clipboard(CLIPBOARD_READ, "https://ui.example/"));
        assert!(!nav.may_read_clipboard(CLIPBOARD_READ, "https://other.example/"));
        for kind in (0..12).filter(|kind| *kind != CLIPBOARD_READ) {
            assert!(!nav.may_read_clipboard(kind, "https://ui.example/"));
        }
        assert_eq!(PermissionKind::ClipboardRead as u32, CLIPBOARD_READ);
        assert_eq!(
            ProcessFailedKind::BrowserProcessExited as u32,
            BROWSER_EXITED
        );
        assert_eq!(ProcessFailedKind::RenderProcessExited as u32, PAGE_EXITED);
    }

    #[test]
    fn chooses_reload_fragment_change_or_full_navigation() {
        let address = Url::parse("https://ui.example/index.html?q=1#route").unwrap();
        for (source, kind) in [
            ("https://UI.example:443/index.html?q=1#route", Load::Reload),
            ("https://ui.example/index.html?q=1#old", Load::Fragment),
            ("https://ui.example/index.html?q=1", Load::Fragment),
            ("https://ui.example/index.html?q=2#route", Load::Navigate),
            ("https://ui.example/other.html?q=1#route", Load::Navigate),
            ("about:blank", Load::Navigate),
        ] {
            assert_eq!(load_kind(source, &address), kind);
        }
        let without = Url::parse("https://ui.example/index.html?q=1").unwrap();
        assert_eq!(load_kind(address.as_str(), &without), Load::Fragment);
    }

    #[test]
    fn fragment_script_encodes_addresses_as_json_strings() {
        let target = Url::parse("https://ui.example/index.html?q=1#'\"fragment").unwrap();
        let script = fragment_script(&target);
        let condition = script.lines().nth(1).unwrap().trim();
        let replace = script.lines().nth(2).unwrap().trim();
        let base_literal = condition
            .strip_prefix("if (location.href.split('#', 1)[0] !== ")
            .unwrap()
            .strip_suffix(") return false;")
            .unwrap();
        let target_literal = replace
            .strip_prefix("history.replaceState(history.state, '', ")
            .unwrap()
            .strip_suffix(");")
            .unwrap();
        assert_eq!(
            serde_json::from_str::<String>(base_literal).unwrap(),
            "https://ui.example/index.html?q=1"
        );
        assert_eq!(
            serde_json::from_str::<String>(target_literal).unwrap(),
            target.as_str()
        );
    }

    #[test]
    fn waits_for_the_current_document_and_keeps_a_document_after_a_cancelled_start() {
        let nav = Navigation::default();
        assert!(!nav.can_post());
        nav.starts(1);
        nav.starts(2);
        assert!(!nav.completes(1, None));
        assert!(!nav.can_post());
        assert!(nav.completes(2, None));
        assert!(nav.can_post());
        nav.starts(3);
        assert!(!nav.can_post());
        assert!(nav.completes(3, Some(bridge::CANCELED)));
        assert!(nav.can_post());
        nav.starts(4);
        nav.content_loading(4);
        assert!(nav.completes(4, Some(WebErrorStatus::CannotConnect as u32)));
        assert!(!nav.can_post());
    }
}
