//! Films and series from our own engine.
//!
//! The engine answers like an addon, and nobody else is asked in its place. The addon keeps the address that every profile
//! already has for it, so nothing that is saved has to change: that address is only a name, and no request goes there.

use std::{marker::PhantomData, pin::pin, sync::Mutex};

use futures::{
    channel::oneshot,
    future::{self, Either},
};
use url::Url;

use crate::{
    addon_transport::{AddonHTTPTransport, AddonTransport},
    constants::{ADDON_MANIFEST_PATH, CINEMETA_URL, FREE_FILMS_URL, OFFICIAL_ADDONS},
    runtime::{ConditionalSend, Env, EnvError, EnvFutureExt, TryEnvFuture},
    types::addon::{Manifest, ResourcePath, ResourceResponse},
};

/// Where the engine is.
struct Engine {
    address: Option<Url>,
    /// Whether somebody told it since the start of the app. Until then the address is the one of the last time, and the
    /// engine can be at another one by now.
    is_told: bool,
    waiting: Vec<oneshot::Sender<()>>,
}

static ENGINE: Mutex<Engine> = Mutex::new(Engine {
    address: None,
    is_told: false,
    waiting: vec![],
});

/// Takes an address like `http://127.0.0.1:11470/films/ar/manifest.json`, or nothing if there is no engine.
/// It returns whether films come from the engine from now on.
pub fn set_films(address: Option<&str>) -> bool {
    let address = address.and_then(on_this_computer);
    let is_set = address.is_some();
    let mut engine = ENGINE.lock().expect("films lock failed");
    engine.address = address;
    engine.is_told = true;
    for waiting in engine.waiting.drain(..) {
        // Nobody listens where the question was dropped.
        let _ = waiting.send(());
    }
    is_set
}

/// Starts with the address of the last time, or with none. What the engine doesn't answer there waits for
/// [`set_films`].
pub fn expect_films(address: Option<&str>) {
    let mut engine = ENGINE.lock().expect("films lock failed");
    engine.address = address.and_then(on_this_computer);
    engine.is_told = false;
}

/// What somebody watches isn't for another computer.
fn on_this_computer(address: &str) -> Option<Url> {
    Url::parse(address).ok().filter(|url| {
        url.scheme() == "http"
            && url.host_str() == Some("127.0.0.1")
            && url.path().ends_with(ADDON_MANIFEST_PATH)
    })
}

fn engine() -> (Option<Url>, bool) {
    let engine = ENGINE.lock().expect("films lock failed");
    (engine.address.to_owned(), engine.is_told)
}

/// Waits until somebody told where the engine is.
async fn told() {
    let waiting = {
        let mut engine = ENGINE.lock().expect("films lock failed");
        if engine.is_told {
            return;
        }
        let (send, receive) = oneshot::channel();
        engine.waiting.push(send);
        receive
    };
    let _ = waiting.await;
}

/// Asks the engine something, with the address of its manifest.
///
/// The address has the language in it, and it can change while the engine answers. The core takes the first answer to a
/// question, so that has to be the one from the last address.
pub fn ask_engine<T, F>(ask: F) -> TryEnvFuture<T>
where
    T: ConditionalSend + 'static,
    F: Fn(Url) -> TryEnvFuture<T> + ConditionalSend + 'static,
{
    async move {
        loop {
            let (address, was_told) = engine();
            let answer = match &address {
                Some(address) => {
                    let told = pin!(told());
                    // At the address of the last time there can be somebody who never answers.
                    match future::select(ask(address.to_owned()), told).await {
                        Either::Left((answer, _)) => answer,
                        Either::Right((_, answer)) if engine().0.as_ref() == Some(address) => {
                            answer.await
                        }
                        Either::Right(_) => continue,
                    }
                }
                None => Err(EnvError::Other("There is no engine for films".to_owned())),
            };
            if engine().0 != address {
                continue;
            }
            if answer.is_ok() || was_told {
                return answer;
            }
            told().await;
        }
    }
    .boxed_env()
}

/// Something can stand behind the address when somebody pasted it, and it is the same addon then.
fn is_films(transport_url: &Url) -> bool {
    transport_url.host() == CINEMETA_URL.host() && transport_url.path() == CINEMETA_URL.path()
}

/// The transport for the addon if our engine answers for it: the one with the films, and the one with the free films.
pub fn films_transport<E: Env + 'static>(transport_url: &Url) -> Option<Box<dyn AddonTransport>> {
    let addon = if is_films(transport_url) {
        &*CINEMETA_URL
    } else if *transport_url == *FREE_FILMS_URL {
        &*FREE_FILMS_URL
    } else {
        return None;
    };
    Some(Box::new(FilmsTransport::<E> {
        addon,
        env: PhantomData,
    }))
}

struct FilmsTransport<E> {
    addon: &'static Url,
    env: PhantomData<E>,
}

/// Where the engine answers for an addon. Films have a language in their address, and the others stand beside them.
fn address_of(addon: &Url, mut engine: Url) -> Url {
    if *addon != *CINEMETA_URL {
        engine.set_path(addon.path());
    }
    engine
}

impl<E: Env + 'static> AddonTransport for FilmsTransport<E> {
    fn resource(&self, path: &ResourcePath) -> TryEnvFuture<ResourceResponse> {
        let (path, addon) = (path.to_owned(), self.addon);
        ask_engine(move |engine| {
            AddonHTTPTransport::<E>::new(address_of(addon, engine)).resource(&path)
        })
    }
    fn manifest(&self) -> TryEnvFuture<Manifest> {
        let addon = OFFICIAL_ADDONS
            .iter()
            .find(|addon| addon.transport_url == *self.addon)
            .expect("the addons of the engine are official");
        future::ok(addon.manifest.to_owned()).boxed_env()
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, MutexGuard};

    use futures::{executor::LocalPool, future::LocalBoxFuture, task::LocalSpawnExt, FutureExt};

    use super::*;

    #[test]
    fn free_films_come_from_the_engine_at_its_own_address() {
        let engine = || Url::parse(ARABIC).unwrap();
        assert_eq!(
            address_of(&FREE_FILMS_URL, engine()).as_str(),
            "http://127.0.0.1:52001/free/manifest.json"
        );
        assert_eq!(address_of(&CINEMETA_URL, engine()).as_str(), ARABIC);
    }

    #[test]
    fn somebody_new_gets_nothing_from_another_maker_but_subtitles() {
        let hosts = OFFICIAL_ADDONS
            .iter()
            .filter(|addon| addon.transport_url != *CINEMETA_URL)
            .filter_map(|addon| addon.transport_url.host_str())
            .collect::<Vec<_>>();
        assert_eq!(
            hosts,
            ["127.0.0.1", "opensubtitles-v3.strem.io", "127.0.0.1"]
        );
    }

    const ENGLISH: &str = "http://127.0.0.1:52001/films/en/manifest.json";
    const ARABIC: &str = "http://127.0.0.1:52001/films/ar/manifest.json";

    /// The engine is one for the whole program, and the tests run at the same time.
    fn alone() -> MutexGuard<'static, ()> {
        static ALONE: Mutex<()> = Mutex::new(());
        ALONE.lock().unwrap_or_else(|error| error.into_inner())
    }

    type Asked = Arc<Mutex<Vec<String>>>;

    /// Asks an engine that answers with its address, but not at the address that is wrong.
    fn question(asked: &Asked, wrong: &'static str) -> LocalBoxFuture<'static, String> {
        let asked = asked.to_owned();
        ask_engine(move |address| {
            asked.lock().unwrap().push(address.to_string());
            match address.as_str() == wrong {
                true => future::err(EnvError::Fetch("nobody is there".to_owned())).boxed_env(),
                false => future::ok(address.to_string()).boxed_env(),
            }
        })
        .map(|answer| answer.unwrap_or_else(|error| error.to_string()))
        .boxed_local()
    }

    #[test]
    fn films_come_only_from_this_computer() {
        for address in [ARABIC, "http://127.0.0.1:11470/films/en/manifest.json"] {
            assert!(on_this_computer(address).is_some(), "{address}");
        }
        for address in [
            "https://films.example/films/ar/manifest.json",
            "http://127.0.0.1.example/films/ar/manifest.json",
            "http://127.0.0.1@films.example/films/ar/manifest.json",
            "http://192.168.1.2:11470/films/ar/manifest.json",
            "http://localhost:52001/films/en/manifest.json",
            "http://127.0.0.1:11470/films/ar",
            "file:///C:/films/ar/manifest.json",
            "",
        ] {
            assert!(on_this_computer(address).is_none(), "{address}");
        }
    }

    #[test]
    fn a_question_waits_until_the_engine_is_there() {
        let _alone = alone();
        for (last_time, now, answer) in [
            (None, Some(ENGLISH), ENGLISH),
            // The engine has another port now, or it wasn't up yet.
            (
                Some("http://127.0.0.1:1/films/en/manifest.json"),
                Some(ENGLISH),
                ENGLISH,
            ),
            (None, None, "Other error: There is no engine for films"),
        ] {
            expect_films(last_time);
            let mut pool = LocalPool::new();
            let asked = Asked::default();
            let wrong = last_time.unwrap_or_default();
            let question = pool
                .spawner()
                .spawn_local_with_handle(question(&asked, wrong))
                .unwrap();
            pool.run_until_stalled();
            set_films(now);
            assert_eq!(pool.run_until(question), answer);
            assert_eq!(
                asked.lock().unwrap().len(),
                last_time.iter().count() + now.iter().count()
            );
        }
    }

    #[test]
    fn somebody_who_never_answers_stops_nobody() {
        let _alone = alone();
        expect_films(Some(ENGLISH));
        let mut pool = LocalPool::new();
        let question = ask_engine(|address| match address.as_str() {
            ENGLISH => future::pending().boxed_env(),
            _ => future::ok(address.to_string()).boxed_env(),
        });
        let question = pool.spawner().spawn_local_with_handle(question).unwrap();
        pool.run_until_stalled();
        set_films(Some(ARABIC));
        assert_eq!(pool.run_until(question).unwrap(), ARABIC);
    }

    #[test]
    fn the_address_can_have_something_behind_it() {
        for address in [
            CINEMETA_URL.as_str(),
            "https://v3-cinemeta.strem.io/manifest.json?version=3",
            "http://v3-cinemeta.strem.io/manifest.json#top",
        ] {
            assert!(is_films(&address.parse().unwrap()), "{address}");
        }
        for address in [
            "https://v3-channels.strem.io/manifest.json",
            "https://v3-cinemeta.strem.io.example/manifest.json",
            "https://example.com/?https://v3-cinemeta.strem.io/manifest.json",
        ] {
            assert!(!is_films(&address.parse().unwrap()), "{address}");
        }
    }

    #[test]
    fn an_error_is_told_once_the_engine_is_known() {
        let _alone = alone();
        set_films(Some(ENGLISH));
        let asked = Asked::default();
        let answer = futures::executor::block_on(question(&asked, ENGLISH));
        assert!(answer.contains("nobody is there"), "{answer}");
        assert_eq!(asked.lock().unwrap().len(), 1);
    }

    #[test]
    fn the_answer_is_in_the_language_of_now() {
        let _alone = alone();
        set_films(Some(ENGLISH));
        let answer = futures::executor::block_on(ask_engine(|address| {
            // Somebody picks another language while the engine answers.
            set_films(Some(ARABIC));
            future::ok(address.to_string()).boxed_env()
        }));
        assert_eq!(answer.unwrap(), ARABIC);
    }
}
