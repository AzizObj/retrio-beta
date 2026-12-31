//! Opens the page, watches its readiness, and responds to server restarts.

use std::{
    cell::{Cell, RefCell},
    thread,
    time::Instant,
};

use serde_json::Value;
use url::{form_urlencoded, Url};

use super::MainWindow;
use crate::stremio_app::{
    dialog,
    limits::ENGINE_DEV_ADDRESS,
    local_webui, log, page,
    requests::{self, lock, WindowRequest},
    start_watch::{Event, StartWatch, Step},
    stremio_server::ServerEvent,
    texts::text,
};

const SERVER_PARAMETER: &str = "streamingServerUrl";

#[derive(Default)]
pub(super) struct PageStart {
    pub watch: RefCell<StartWatch>,
    stamp: Cell<u64>,
    asking: Cell<bool>,
    /// The browser is gone, and the person decides whether another one starts.
    lost: Cell<bool>,
    navigate: RefCell<Option<String>>,
}

impl MainWindow {
    pub(super) fn start_server(&self) {
        if let Some(server) = self.server.get() {
            server.start(self.endpoint());
        }
    }

    pub(super) fn receive_server(&self) {
        let Some(server) = self.server.get() else {
            return;
        };
        for event in server.events() {
            if self.ending.get() {
                break;
            }
            match event {
                ServerEvent::Ready(address) => self.server_ready(address),
                ServerEvent::Failed(details) => self.server_failed(&log::clean(&details)),
            }
        }
    }

    fn server_ready(&self, address: String) {
        let watching = self.web.watch_engine();
        let same = self.address.borrow().as_deref() == Some(address.as_str());
        let stays = self.page_start.watch.borrow().is_ready() && same;
        match watching {
            Ok(()) if stays => self.send(page::message("server-restarted", Value::Null)),
            Ok(()) => self.open_page(Some(address)),
            Err(error) => {
                if stays || self.prepare_page(Some(address)).is_some() {
                    self.page_failure(error.to_string());
                }
            }
        }
    }

    fn server_failed(&self, detail: &str) {
        eprintln!("Streaming server failed: {}", on_one_line(detail));
        if self.address.borrow().is_some() && self.restarts.allow(Instant::now()) {
            self.start_server();
            return;
        }
        self.hide_splash();
        self.show();
        let retry = dialog::retry(
            self.window.handle.hwnd(),
            &with_detail(server_question(), detail),
        );
        if self.ending.get() {
            return;
        }
        if retry {
            self.restarts.forget();
            if !self.page_start.watch.borrow().is_ready() && !self.options.no_splash {
                self.splash.show(self.window.handle);
            }
            self.start_server();
        } else if self.page_start.watch.borrow().is_ready() {
            self.address.replace(None);
            *lock(&self.local_server) = None;
        } else {
            self.open_page(None);
        }
    }

    fn endpoint(&self) -> Option<String> {
        endpoint(
            self.options.webui_url.as_deref(),
            self.options.development,
            local_webui::endpoint,
        )
    }

    pub(super) fn open_page(&self, server: Option<String>) {
        let Some(step) = self.prepare_page(server) else {
            return;
        };
        match self.navigate() {
            Ok(()) => self.act(step),
            Err(error) => self.page_failure(error.to_string()),
        }
    }

    fn prepare_page(&self, server: Option<String>) -> Option<Step> {
        let Some(endpoint) = self.endpoint() else {
            self.hide_splash();
            dialog::error(
                self.window.handle.hwnd(),
                text(
                    "Some files of the app are missing. Install it again.",
                    "بعض ملفات التطبيق ناقصة. أعد تثبيته.",
                ),
            );
            self.quit();
            return None;
        };
        // A server that comes back at another address leaves the person where they are.
        let place = Some(&self.page_start.watch)
            .filter(|watch| watch.borrow().is_ready())
            .and_then(|_| self.web.source());
        let target = page_address(endpoint, server.as_deref(), place.as_deref());
        *lock(&self.local_server) = server
            .as_ref()
            .filter(|address| local_address(address))
            .cloned();
        self.address.replace(server);
        self.page_start.navigate.replace(Some(target));
        self.page_start.stamp.set(self.page_start.stamp.get() + 1);
        self.command.borrow_mut().invalidate();
        Some(self.page_start.watch.borrow_mut().opened())
    }

    fn navigate(&self) -> webview2::Result<()> {
        let target = self.page_start.navigate.borrow().clone();
        let lost = self.page_start.lost.take();
        if lost {
            self.web.restart();
        }
        if let Some(target) = target {
            self.web.navigate(target)?;
            self.page_start.navigate.take();
            Ok(())
        } else if lost {
            Ok(()) // It opens the last address by itself.
        } else {
            self.web.retry()
        }
    }

    fn retry_page(&self) -> webview2::Result<()> {
        self.page_start.stamp.set(self.page_start.stamp.get() + 1);
        self.command.borrow_mut().invalidate();
        let step = self.page_start.watch.borrow_mut().retried();
        self.navigate()?;
        self.act(step);
        Ok(())
    }

    /// The page crashed. It opens again where it was, and when that place is the reason, from the start.
    pub(super) fn page_lost(&self, all: bool) {
        self.full_screen(false);
        let now = Instant::now();
        let again = self.losses.any(now);
        self.command.borrow_mut().invalidate();
        // A page that fails all the time opens again only when the person wants it to. A question that is already open asks
        // the same, so its answer still counts.
        if !self.losses.allow(now) {
            self.page_start.lost.set(true);
            self.page_failure(String::new());
            return;
        }
        self.page_start.stamp.set(self.page_start.stamp.get() + 1);
        let step = self.page_start.watch.borrow_mut().opened();
        let opened = if all || again {
            self.web.restart();
            Ok(())
        } else {
            self.web.reload()
        };
        match opened {
            Ok(()) => self.act(step),
            Err(error) => self.page_failure(error.to_string()),
        }
    }

    pub(super) fn watch(&self, event: Event) {
        let step = {
            let mut watch = self.page_start.watch.borrow_mut();
            let was_ready = watch.is_ready();
            let step = watch.event(event);
            if !was_ready && watch.is_ready() {
                self.page_start.stamp.set(self.page_start.stamp.get() + 1);
            }
            step
        };
        self.act(step);
    }

    fn act(&self, step: Step) {
        let (event, time) = match step {
            Step::Nothing => return,
            Step::WaitForPage { number, time } => (Event::Timeout(number), time),
            Step::RetryAfter { number, time } => (Event::Retry(number), time),
            Step::RetryNow => {
                if let Err(error) = self.retry_page() {
                    self.page_failure(error.to_string());
                }
                return;
            }
            Step::Ask(detail) => return self.page_failure(detail),
        };
        let Some(queue) = self.queue.get().cloned() else {
            return;
        };
        if let Err(error) = requests::spawn("page startup timer", move || {
            thread::sleep(time);
            queue.push(WindowRequest::Watch(event));
        }) {
            self.page_failure(format!("Could not start the page timer: {error}"));
        }
    }

    fn page_failure(&self, mut detail: String) {
        if self.page_start.asking.get() {
            return;
        }
        while !self.ending.get() {
            let stamp = self.page_start.stamp.get();
            let detail_for_user = log::clean(&detail);
            eprintln!("The page did not start: {}", on_one_line(&detail_for_user));
            self.hide_splash();
            self.show();
            let message = text(
                "The app could not show its interface. Try again? If you cancel, the app closes.",
                "تعذّر عرض واجهة التطبيق. هل تريد المحاولة مرة أخرى؟ إذا ألغيت، يُغلق التطبيق.",
            );
            self.page_start.asking.set(true);
            let retry = dialog::retry(
                self.window.handle.hwnd(),
                &with_detail(message, &detail_for_user),
            );
            self.page_start.asking.set(false);
            if self.ending.get() || self.page_start.stamp.get() != stamp {
                return;
            }
            if !retry {
                self.quit();
                return;
            }
            self.losses.forget();
            if !self.options.no_splash {
                self.splash.show(self.window.handle);
            }
            match self.retry_page() {
                Ok(()) => return,
                Err(error) => detail = error.to_string(),
            }
        }
    }
}

fn endpoint(
    override_url: Option<&str>,
    development: bool,
    bundled: impl FnOnce() -> Option<String>,
) -> Option<String> {
    match (override_url, development) {
        (Some(url), _) => Some(url.into()),
        (None, true) => Some(format!("http://{ENGINE_DEV_ADDRESS}")),
        (None, false) => bundled(),
    }
}

/// The page with the address of the server, at the place of another address of it when there is one.
fn page_address(page: String, server: Option<&str>, place: Option<&str>) -> String {
    let Some(server) = server else { return page };
    let base = page.split('#').next().unwrap_or_default();
    let place = place
        .and_then(|place| place.split_once('#'))
        .map_or("/", |(_, place)| place);
    let (route, query) = place.split_once('?').unwrap_or((place, ""));
    let query = form_urlencoded::Serializer::new(String::new())
        .extend_pairs(
            form_urlencoded::parse(query.as_bytes()).filter(|(name, _)| name != SERVER_PARAMETER),
        )
        .append_pair(SERVER_PARAMETER, server.trim_end_matches('/'))
        .finish();
    format!("{base}#{route}?{query}")
}

fn local_address(address: &str) -> bool {
    Url::parse(address).is_ok_and(|url| {
        matches!(url.scheme(), "http" | "https")
            && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
    })
}

fn with_detail(message: &str, detail: &str) -> String {
    if detail.is_empty() {
        message.into()
    } else {
        format!("{message}\n\n{detail}")
    }
}

fn server_question() -> &'static str {
    text(
        "The streaming server does not work. Start it again? Without it, torrents and some other videos do not play.",
        "خادم البث لا يعمل. هل تريد تشغيله مرة أخرى؟ بدونه لا تعمل روابط التورنت وبعض الفيديوهات الأخرى.",
    )
}

fn on_one_line(detail: &str) -> String {
    detail.replace(['\r', '\n'], " ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_the_endpoint_by_override_development_and_bundle() {
        let bundled = || Some("bundled".into());
        assert_eq!(
            endpoint(Some("override"), true, bundled).as_deref(),
            Some("override")
        );
        assert_eq!(
            endpoint(None, true, bundled).as_deref(),
            Some("http://127.0.0.1:11470")
        );
        assert_eq!(endpoint(None, false, bundled).as_deref(), Some("bundled"));
        assert_eq!(endpoint(None, false, || None), None);
    }

    #[test]
    fn rewrites_only_the_fragment_when_the_server_is_present() {
        let base = "https://example.test/index?q=one#route";
        assert_eq!(page_address(base.into(), None, None), base);
        assert_eq!(page_address(base.into(), Some("http://[::1]:9999/"), None),
            "https://example.test/index?q=one#/?streamingServerUrl=http%3A%2F%2F%5B%3A%3A1%5D%3A9999");
        assert_eq!(page_address(base.into(), Some("http://127.0.0.1:7"), Some("https://example.test/#/player/a%2Fb?streamingServerUrl=old&x=1")),
            "https://example.test/index?q=one#/player/a%2Fb?x=1&streamingServerUrl=http%3A%2F%2F127.0.0.1%3A7");
        assert_eq!(
            page_address(base.into(), Some("http://127.0.0.1:7"), Some("about:blank")),
            "https://example.test/index?q=one#/?streamingServerUrl=http%3A%2F%2F127.0.0.1%3A7"
        );
    }

    #[test]
    fn keeps_only_loopback_http_or_https_as_the_local_server() {
        for address in [
            "http://localhost:3/",
            "https://127.0.0.1:4",
            "http://[::1]:4",
        ] {
            assert!(local_address(address));
        }
        for address in [
            "ftp://localhost",
            "http://localhost.test/",
            "http://127.0.0.2/",
            "broken",
        ] {
            assert!(!local_address(address));
        }
    }

    #[test]
    fn displays_an_empty_line_only_when_there_is_detail() {
        assert_eq!(with_detail("Question", ""), "Question");
        assert_eq!(with_detail("Question", "Details"), "Question\n\nDetails");
    }
}
