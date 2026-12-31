mod env;
mod fetch;
mod model;
mod storage;

use std::{
    cell::Cell,
    collections::VecDeque,
    io,
    panic::{catch_unwind, AssertUnwindSafe},
    path::Path,
    sync::{mpsc::sync_channel, mpsc::SyncSender, Arc},
    thread::{self, JoinHandle},
};

use futures::{
    channel::{mpsc, oneshot},
    executor::block_on,
    future::poll_fn,
    stream::FuturesUnordered,
    FutureExt, StreamExt,
};
use serde::Deserialize;
use stremio_core::constants::CATALOG_PAGE_SIZE;
use stremio_core::runtime::{
    msg::{Action, ActionCatalogsWithExtra, ActionLoad, Msg},
    Effect, EnvError, EnvFuture, Model, Runtime, RuntimeAction, RuntimeEvent,
};
use thiserror::Error;

pub use crate::fetch::{Answer, HostRequest};
use crate::{
    env::{NativeEnv, Registration, Session},
    model::{NativeModel, NativeModelField as Field},
};

/// Callbacks belong to the app. Both should return promptly.
pub trait Host: Send + Sync + 'static {
    fn fetch(&self, request: HostRequest, answer: Answer);
    fn event(&self, event: String);
}

#[derive(Debug, Error)]
pub enum StartError {
    #[error("a core is already running")]
    AlreadyRunning,
    #[error("could not open the storage folder: {0}")]
    Folder(io::Error),
    #[error("{0}")]
    Storage(EnvError),
    #[error("could not start a core thread: {0}")]
    Thread(io::Error),
    #[error("the core failed to initialize")]
    Initialization,
}

#[derive(Debug, Error)]
pub enum DispatchError {
    #[error("invalid action or model field")]
    InvalidAction,
    #[error("the model field does not handle this action")]
    UnsupportedAction,
    #[error("the core could not dispatch the action")]
    Runtime,
}

#[derive(Debug, Error)]
pub enum StateError {
    #[error("unknown model field")]
    UnknownField,
    #[error("the core could not serialize the model field")]
    Runtime,
}

type NativeRuntime = Runtime<NativeEnv, RuntimeModel>;
type NativeAction = RuntimeAction<NativeEnv, RuntimeModel>;
type NativeEvent = RuntimeEvent<NativeEnv, RuntimeModel>;
type Job = EnvFuture<'static, ()>;

enum Work {
    Dispatch(Box<NativeAction>, SyncSender<Result<(), DispatchError>>),
    State(Field, SyncSender<Result<String, StateError>>),
    Effect { sequential: bool, future: Job },
    Stop,
}

thread_local! {
    static ON_RUNTIME: Cell<bool> = const { Cell::new(false) };
    static ON_EVENTS: Cell<bool> = const { Cell::new(false) };
    static UPDATE_FAILED: Cell<bool> = const { Cell::new(false) };
}

pub struct Core {
    jobs: mpsc::UnboundedSender<Work>,
    worker: Option<JoinHandle<()>>,
}

impl Core {
    pub fn start(folder: &Path, host: Arc<dyn Host>) -> Result<Self, StartError> {
        let (jobs, inbox) = mpsc::unbounded();
        let (cancel, stopping) = oneshot::channel();
        let (registration, session) =
            Registration::acquire(folder, host, jobs.clone(), stopping.shared())?;
        let (started, result) = sync_channel(1);
        let worker = thread::Builder::new()
            .name("noir-core".to_owned())
            .spawn(move || {
                let _registration = registration;
                ON_RUNTIME.set(true);
                tracing::dispatcher::with_default(&session.diagnostics, || {
                    run(session.clone(), inbox, cancel, started);
                });
            })
            .map_err(StartError::Thread)?;
        let core = Self {
            jobs,
            worker: Some(worker),
        };
        result.recv().map_err(|_| StartError::Initialization)??;
        Ok(core)
    }

    pub fn dispatch(&self, action: &str) -> Result<(), DispatchError> {
        let (field, action) = serde_json::from_str::<WireAction>(action)
            .map_err(|_| DispatchError::InvalidAction)?
            .into_parts();
        if !valid_bounds(&action) {
            return Err(DispatchError::InvalidAction);
        }
        if !supports(&action, field.as_ref()) {
            return Err(DispatchError::UnsupportedAction);
        }
        if ON_RUNTIME.get() {
            return Err(DispatchError::Runtime);
        }
        let (send, receive) = sync_channel(1);
        self.jobs
            .unbounded_send(Work::Dispatch(
                Box::new(RuntimeAction { action, field }),
                send,
            ))
            .map_err(|_| DispatchError::Runtime)?;
        receive.recv().map_err(|_| DispatchError::Runtime)?
    }

    /// Take films from our engine, by an address like `http://127.0.0.1:11470/films/ar/manifest.json`, or tell that
    /// there is no engine. Until one of the two is told, every question about films waits.
    /// It returns whether they come from the engine from now on.
    pub fn set_films(&self, address: Option<&str>) -> bool {
        stremio_core::addon_transport::set_films(address)
    }

    /// Get the core's serialized model using its snake_case field name.
    pub fn state(&self, field: &str) -> Result<String, StateError> {
        let field = Field::deserialize(
            serde::de::value::StrDeserializer::<serde::de::value::Error>::new(field),
        )
        .map_err(|_| StateError::UnknownField)?;
        if ON_RUNTIME.get() {
            return Err(StateError::Runtime);
        }
        let (send, receive) = sync_channel(1);
        self.jobs
            .unbounded_send(Work::State(field, send))
            .map_err(|_| StateError::Runtime)?;
        receive.recv().map_err(|_| StateError::Runtime)?
    }

    /// Stop accepting network replies and finish queued saves. Call from outside host callbacks.
    pub fn stop(self) {
        drop(self);
    }
}

impl Drop for Core {
    fn drop(&mut self) {
        let _ = self.jobs.unbounded_send(Work::Stop);
        // A callback releasing the last handle must return before its thread can finish.
        if !ON_RUNTIME.get() && !ON_EVENTS.get() {
            if let Some(worker) = self.worker.take() {
                if worker.join().is_err() {
                    tracing::error!("Core worker panicked");
                }
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum WireAction {
    Nested {
        field: Option<Field>,
        action: Action,
    },
    Flat {
        field: Option<Field>,
        #[serde(flatten)]
        action: Action,
    },
}

impl WireAction {
    fn into_parts(self) -> (Option<Field>, Action) {
        match self {
            Self::Nested { field, action } | Self::Flat { field, action } => (field, action),
        }
    }
}

fn valid_bounds(action: &Action) -> bool {
    match action {
        Action::CatalogsWithExtra(ActionCatalogsWithExtra::LoadRange(range)) => {
            range.start <= range.end
        }
        Action::Load(ActionLoad::LibraryWithFilters(selected)) => selected
            .request
            .page
            .get()
            .checked_mul(CATALOG_PAGE_SIZE)
            .is_some(),
        _ => true,
    }
}

fn supports(action: &Action, field: Option<&Field>) -> bool {
    use Field::*;
    let fields: &[Field] = match action {
        Action::Ctx(_) => &[Ctx],
        Action::CatalogWithFilters(_) => &[Discover, RemoteAddons],
        Action::CatalogsWithExtra(_) => &[Board, Search],
        Action::LibraryWithFilters(_) => &[Library],
        Action::MetaDetails(_) => &[MetaDetails],
        Action::StreamingServer(_) => &[StreamingServer],
        Action::Player(_) => &[Player],
        Action::Search(_) => &[LocalSearch],
        Action::Load(load) => match load {
            ActionLoad::AddonDetails(_) => &[AddonDetails],
            ActionLoad::CatalogWithFilters(_) | ActionLoad::CatalogWithFiltersSelection(_) => {
                &[Discover, RemoteAddons]
            }
            ActionLoad::CatalogsWithExtra(_) => &[Board, Search],
            ActionLoad::InstalledAddonsWithFilters(_) => &[InstalledAddons],
            ActionLoad::LibraryWithFilters(_) => &[Library],
            ActionLoad::LocalSearch => &[LocalSearch],
            ActionLoad::MetaDetails(_) => &[MetaDetails],
            ActionLoad::Player(_) => &[Player],
            _ => &[],
        },
        Action::Unload => &[
            Board,
            Search,
            Discover,
            RemoteAddons,
            Library,
            MetaDetails,
            InstalledAddons,
            AddonDetails,
            Player,
        ],
        _ => &[],
    };
    field.map_or(!fields.is_empty(), |field| fields.contains(field))
}

// Upstream tracing includes add-on URLs. Host diagnostics use fixed messages.
fn upstream<T>(operation: impl FnOnce() -> T) -> std::thread::Result<T> {
    catch_unwind(AssertUnwindSafe(|| {
        tracing::subscriber::with_default(tracing::subscriber::NoSubscriber::default(), operation)
    }))
}

#[derive(Clone)]
struct RuntimeModel {
    model: NativeModel,
    diagnostics: tracing::Dispatch,
}

impl Model<NativeEnv> for RuntimeModel {
    type Field = Field;

    fn update(&mut self, msg: &Msg) -> (Vec<Effect>, Vec<Field>) {
        let result = catch_unwind(AssertUnwindSafe(|| self.model.update(msg)));
        self.finish_update(result)
    }

    fn update_field(&mut self, msg: &Msg, field: &Field) -> (Vec<Effect>, Vec<Field>) {
        let result = catch_unwind(AssertUnwindSafe(|| self.model.update_field(msg, field)));
        self.finish_update(result)
    }
}

impl RuntimeModel {
    fn finish_update(
        &self,
        result: thread::Result<(Vec<Effect>, Vec<Field>)>,
    ) -> (Vec<Effect>, Vec<Field>) {
        result.unwrap_or_else(|_| {
            // Catch while the runtime still owns its write guard so it stays usable.
            UPDATE_FAILED.set(true);
            tracing::dispatcher::with_default(&self.diagnostics, || {
                tracing::error!("Core model update panicked");
            });
            (vec![], vec![])
        })
    }
}

fn run(
    session: Arc<Session>,
    mut inbox: mpsc::UnboundedReceiver<Work>,
    cancel: oneshot::Sender<()>,
    started: SyncSender<Result<(), StartError>>,
) {
    let initialized = upstream(|| {
        let (model, effects) = NativeModel::load(&session.storage).map_err(StartError::Storage)?;
        let model = RuntimeModel {
            model,
            diagnostics: session.diagnostics.clone(),
        };
        Ok(Runtime::new(model, effects.into_iter().collect(), 1000))
    })
    .unwrap_or_else(|_| {
        tracing::error!("Core initialization panicked");
        Err(StartError::Initialization)
    });
    let (runtime, runtime_events) = match initialized {
        Ok(pair) => pair,
        Err(error) => {
            let _ = started.send(Err(error));
            return;
        }
    };
    let (outgoing, mut incoming) = mpsc::unbounded::<NativeEvent>();
    let events = thread::Builder::new()
        .name("noir-events".to_owned())
        .spawn(move || {
            ON_EVENTS.set(true);
            tracing::dispatcher::with_default(&session.diagnostics, || {
                block_on(async {
                    while let Some(event) = incoming.next().await {
                        match serde_json::to_string(&event) {
                            Ok(json) => {
                                if catch_unwind(AssertUnwindSafe(|| session.host.event(json)))
                                    .is_err()
                                {
                                    tracing::error!("Host event callback panicked");
                                }
                            }
                            Err(_) => tracing::error!("Could not serialize core event"),
                        }
                    }
                })
            });
        });
    let events = match events {
        Ok(events) => events,
        Err(error) => {
            let _ = started.send(Err(StartError::Thread(error)));
            return;
        }
    };
    let _ = started.send(Ok(()));
    block_on(drive(
        &runtime,
        &mut inbox,
        cancel,
        runtime_events,
        outgoing,
    ));
    drop(inbox);
    drop(runtime);
    if events.join().is_err() {
        tracing::error!("Core event thread panicked");
    }
}

async fn drive(
    runtime: &NativeRuntime,
    inbox: &mut mpsc::UnboundedReceiver<Work>,
    cancel: oneshot::Sender<()>,
    mut events: mpsc::Receiver<NativeEvent>,
    outgoing: mpsc::UnboundedSender<NativeEvent>,
) {
    let mut cancel = Some(cancel);
    let mut waiting = VecDeque::new();
    let mut running = FuturesUnordered::new();
    let mut sequential_busy = false;
    loop {
        // Drain the runtime even while the host is handling an earlier event.
        while let Ok(event) = events.try_recv() {
            let _ = outgoing.unbounded_send(event);
        }
        if !sequential_busy {
            if let Some(future) = waiting.pop_front() {
                running.push(run_effect(future, true));
                sequential_busy = true;
            }
        }
        let work = if cancel.is_none() && running.is_empty() {
            // Effects can enqueue further work on their final poll.
            inbox.try_recv().ok()
        } else {
            futures::select! {
                work = inbox.next() => work,
                sequential = running.select_next_some() => {
                    sequential_busy &= !sequential;
                    continue;
                }
            }
        };
        match work {
            Some(Work::Dispatch(action, reply)) => {
                let result = if cancel.is_none() || runtime.model().is_err() {
                    Err(DispatchError::Runtime)
                } else {
                    UPDATE_FAILED.set(false);
                    upstream(|| runtime.dispatch(*action))
                        .map_err(|_| {
                            tracing::error!("Core dispatch panicked");
                            DispatchError::Runtime
                        })
                        .and_then(|()| {
                            if UPDATE_FAILED.replace(false) {
                                Err(DispatchError::Runtime)
                            } else {
                                Ok(())
                            }
                        })
                };
                let _ = reply.send(result);
            }
            Some(Work::State(field, reply)) => {
                let result = upstream(|| {
                    runtime
                        .model()
                        .map_err(|_| StateError::Runtime)?
                        .model
                        .state(field)
                        .map_err(|_| StateError::Runtime)
                })
                .unwrap_or(Err(StateError::Runtime));
                let _ = reply.send(result);
            }
            Some(Work::Effect {
                sequential: true,
                future,
            }) => waiting.push_back(future),
            Some(Work::Effect {
                sequential: false,
                future,
            }) => running.push(run_effect(future, false)),
            Some(Work::Stop) => {
                if let Some(cancel) = cancel.take() {
                    let _ = cancel.send(());
                }
                // Questions that still wait for the engine would hold the end up for good.
                stremio_core::addon_transport::set_films(None);
            }
            None => break,
        }
    }
}

async fn run_effect(mut future: Job, sequential: bool) -> bool {
    let result = poll_fn(|cx| match upstream(|| future.as_mut().poll(cx)) {
        Ok(poll) => poll.map(Ok),
        Err(_) => std::task::Poll::Ready(Err(())),
    })
    .await;
    if result.is_err() {
        tracing::error!("Core effect panicked");
    }
    sequential
}
