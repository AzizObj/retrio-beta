//! Watches the running engine and adds its token to eligible browser requests.

use std::cell::RefCell;

use webview2::{Result, WebView};
use webview2_sys::WebResourceContext;

use super::navigation;
use crate::stremio_app::stremio_server::engine::Engine;

const TOKEN_HEADER: &str = "X-Rivulet-Token";

#[derive(Default)]
pub(super) struct Filter(RefCell<Option<String>>);

impl Filter {
    /// A new web view has none.
    pub(super) fn forget(&self) {
        self.0.replace(None);
    }

    pub(super) fn update(&self, view: &WebView) -> Result<()> {
        let next = Engine::running().map(|engine| format!("{}*", engine.address));
        let current = self.0.borrow().clone();
        if current == next {
            return Ok(());
        }
        if let Some(current) = current {
            view.remove_web_resource_requested_filter(&current, WebResourceContext::All)?;
            self.0.replace(None);
        }
        if let Some(next) = next {
            view.add_web_resource_requested_filter(&next, WebResourceContext::All)?;
            self.0.replace(Some(next));
        }
        Ok(())
    }
}

pub(super) fn bind(view: &WebView) -> Result<()> {
    view.add_web_resource_requested(|view, args| {
        let Some(engine) = Engine::running() else {
            return Ok(());
        };
        let kind = args.get_resource_context()?;
        let request = args.get_request()?;
        let source = view.get_source()?;
        if let Some(token) = token_for(&engine, &source, kind, &request.get_uri()?) {
            request.get_headers()?.set_header(TOKEN_HEADER, token)?;
        }
        Ok(())
    })?;
    Ok(())
}

fn token_for<'a>(
    engine: &'a Engine,
    source: &str,
    kind: WebResourceContext,
    address: &str,
) -> Option<&'a str> {
    if !matches!(
        kind,
        WebResourceContext::Fetch | WebResourceContext::XmlHttpRequest
    ) || !navigation::origin(source)
        .is_some_and(|origin| origin.ascii_serialization() == engine.origin)
    {
        return None;
    }
    engine.own(address).map(|_| engine.token.as_str())
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;
    use crate::stremio_app::stremio_server::engine::Settings;

    #[test]
    fn authenticates_only_script_requests_from_the_engine_page_to_the_engine() {
        let page = "https://ui.example/index.html";
        let server = "http://127.0.0.1:11470/";
        let settings = Settings::new(page, Path::new("data")).unwrap();
        Engine::started(server, &settings);
        let engine = Engine::running().unwrap();
        let target = "http://127.0.0.1:11470/path";
        for context in [
            WebResourceContext::Fetch,
            WebResourceContext::XmlHttpRequest,
        ] {
            assert_eq!(
                token_for(&engine, page, context, target),
                Some(engine.token.as_str())
            );
        }
        for context in [
            WebResourceContext::Document,
            WebResourceContext::Script,
            WebResourceContext::Media,
        ] {
            assert!(token_for(&engine, page, context, target).is_none());
        }
        for source in [
            "https://ui.example:444/",
            "http://ui.example/",
            "about:blank",
            "https://other.example/",
        ] {
            assert!(token_for(&engine, source, WebResourceContext::Fetch, target).is_none());
        }
        for address in [
            "http://127.0.0.1:11471/path",
            "http://user@127.0.0.1:11470/path",
            "https://other.example/path",
        ] {
            assert!(token_for(&engine, page, WebResourceContext::Fetch, address).is_none());
        }
        Engine::ended();
        assert!(Engine::running().is_none());
    }
}
