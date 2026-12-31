use std::{
    future::Future,
    path::Path,
    sync::{Arc, Mutex},
};

use chrono::{DateTime, Utc};
use futures::{
    channel::{mpsc, oneshot},
    future::{ready, Shared},
};
use http::Request;
use serde::{de::DeserializeOwned, Serialize};
use stremio_core::{
    addon_transport::{
        expect_films, films_transport, AddonHTTPTransport, AddonTransport, UnsupportedTransport,
    },
    models::{ctx::Ctx, streaming_server::StreamingServer},
    runtime::{Env, EnvError, EnvFuture, EnvFutureExt, TryEnvFuture},
};
use url::Url;

use crate::{fetch, storage::Storage, Host, StartError, Work};

static CURRENT: Mutex<Option<Arc<Session>>> = Mutex::new(None);

pub(crate) struct Session {
    pub(crate) storage: Storage,
    pub(crate) host: Arc<dyn Host>,
    pub(crate) stopping: Shared<oneshot::Receiver<()>>,
    pub(crate) diagnostics: tracing::Dispatch,
    jobs: mpsc::UnboundedSender<Work>,
}

pub(crate) struct Registration;

impl Registration {
    pub(crate) fn acquire(
        folder: &Path,
        host: Arc<dyn Host>,
        jobs: mpsc::UnboundedSender<Work>,
        stopping: Shared<oneshot::Receiver<()>>,
    ) -> Result<(Self, Arc<Session>), StartError> {
        let mut current = CURRENT.lock().expect("session lock");
        if current.is_some() {
            return Err(StartError::AlreadyRunning);
        }
        let session = Arc::new(Session {
            storage: Storage::new(folder).map_err(StartError::Folder)?,
            host,
            stopping,
            diagnostics: tracing::dispatcher::get_default(Clone::clone),
            jobs,
        });
        *current = Some(session.clone());
        Ok((Self, session))
    }
}

impl Drop for Registration {
    fn drop(&mut self) {
        // The engine gets another port when the app opens the next time.
        expect_films(None);
        let old = CURRENT.lock().expect("session lock").take();
        drop(old);
    }
}

fn current() -> Option<Arc<Session>> {
    CURRENT.lock().expect("session lock").clone()
}

pub(crate) struct NativeEnv;

impl Env for NativeEnv {
    fn addon_transport(transport_url: &Url) -> Box<dyn AddonTransport> {
        films_transport::<Self>(transport_url).unwrap_or_else(|| match transport_url.scheme() {
            "http" | "https" => Box::new(AddonHTTPTransport::<Self>::new(transport_url.to_owned())),
            _ => Box::new(UnsupportedTransport::new(transport_url.to_owned())),
        })
    }

    fn fetch<IN, OUT>(request: Request<IN>) -> TryEnvFuture<OUT>
    where
        IN: Serialize + Send + 'static,
        OUT: DeserializeOwned + Send + 'static,
    {
        let session = current();
        async move {
            let session = session.ok_or_else(stopped)?;
            fetch::json(&session, request).await
        }
        .boxed_env()
    }

    fn fetch_text(request: Request<()>) -> TryEnvFuture<String> {
        let session = current();
        async move {
            let session = session.ok_or_else(stopped)?;
            fetch::text(&session, request).await
        }
        .boxed_env()
    }

    fn get_storage<T: DeserializeOwned + Send + 'static>(key: &str) -> TryEnvFuture<Option<T>> {
        let result = current()
            .ok_or(EnvError::StorageUnavailable)
            .and_then(|session| session.storage.get(key));
        ready(result).boxed_env()
    }

    fn set_storage<T: Serialize>(key: &str, value: Option<&T>) -> TryEnvFuture<()> {
        let bytes = value.map(serde_json::to_vec).transpose().map_err(|_| {
            EnvError::StorageWriteError("could not serialize stored value".to_owned())
        });
        let session = current();
        let key = key.to_owned();
        async move {
            let session = session.ok_or(EnvError::StorageUnavailable)?;
            session.storage.write(key, bytes?)
        }
        .boxed_env()
    }

    fn exec_concurrent<F: Future<Output = ()> + Send + 'static>(future: F) {
        queue(false, future);
    }

    fn exec_sequential<F: Future<Output = ()> + Send + 'static>(future: F) {
        queue(true, future);
    }

    fn now() -> DateTime<Utc> {
        Utc::now()
    }

    fn flush_analytics() -> EnvFuture<'static, ()> {
        ready(()).boxed_env()
    }

    fn analytics_context(_: &Ctx, _: &StreamingServer, _: &str) -> serde_json::Value {
        serde_json::Value::Null
    }

    #[cfg(debug_assertions)]
    fn log(_: String) {}
}

fn queue(sequential: bool, future: impl Future<Output = ()> + Send + 'static) {
    if let Some(session) = current() {
        let _ = session.jobs.unbounded_send(Work::Effect {
            sequential,
            future: future.boxed_env(),
        });
    }
}

fn stopped() -> EnvError {
    EnvError::Fetch("Core is stopping".to_owned())
}
