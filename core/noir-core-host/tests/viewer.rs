use std::{
    cell::RefCell,
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc, Arc, Mutex, MutexGuard,
    },
    thread,
    time::{Duration, Instant},
};

use noir_core_host::{Answer, Core, DispatchError, Host, HostRequest, StartError};
use serde_json::{json, Value};
use stremio_core::{
    constants::{LIBRARY_RECENT_COUNT, OFFICIAL_ADDONS, SCHEMA_VERSION},
    runtime::EnvError,
    types::profile::Profile,
};

#[path = "../src/storage.rs"]
mod storage;

const LIMIT: Duration = Duration::from_secs(8);
static ONE_CORE: Mutex<()> = Mutex::new(());

fn reserve_core() -> MutexGuard<'static, ()> {
    ONE_CORE.lock().unwrap_or_else(|error| error.into_inner())
}

struct Folder(PathBuf);

impl Folder {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        loop {
            let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("target");
            fs::create_dir_all(&root).unwrap();
            let path = root.join(format!(
                "viewer-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            match fs::create_dir(&path) {
                Ok(()) => return Self(path),
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(error) => panic!("{error}"),
            }
        }
    }

    fn file(&self, key: &str) -> PathBuf {
        self.0.join(format!("key-{}.json", hex::encode(key)))
    }

    fn seed(&self, key: &str, bytes: impl AsRef<[u8]>) {
        fs::write(self.file(key), bytes).unwrap();
    }

    fn files(&self) -> BTreeMap<PathBuf, Vec<u8>> {
        fs::read_dir(&self.0)
            .unwrap()
            .map(|entry| {
                let path = entry.unwrap().path();
                (path.clone(), fs::read(path).unwrap())
            })
            .collect()
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

struct MemoryHost {
    fetch: Box<dyn Fn(HostRequest, Answer) + Send + Sync>,
    event: Box<dyn Fn(String) + Send + Sync>,
}

fn memory(fetch: impl Fn(HostRequest, Answer) + Send + Sync + 'static) -> Arc<MemoryHost> {
    Arc::new(MemoryHost {
        fetch: Box::new(fetch),
        event: Box::new(|_| {}),
    })
}

impl Host for MemoryHost {
    fn fetch(&self, request: HostRequest, answer: Answer) {
        (self.fetch)(request, answer);
    }

    fn event(&self, event: String) {
        (self.event)(event);
    }
}

fn offline() -> Arc<MemoryHost> {
    memory(|_, answer| answer.error("Unavailable in the test".to_owned()))
}

fn meta(id: &str) -> Value {
    json!({"id":id,"type":"movie","name":id})
}

fn catalog(id: &str) -> String {
    json!({"metas":[meta(id)]}).to_string()
}

fn state(core: &Core, field: &str) -> Value {
    serde_json::from_str(&core.state(field).unwrap()).unwrap()
}

fn load_home(core: &Core) {
    core.dispatch(
        r#"{"field":"board","action":"Load","args":{"model":"CatalogsWithExtra","args":{}}}"#,
    )
    .unwrap();
    core.dispatch(r#"{"field":"board","action":{"action":"CatalogsWithExtra","args":{"action":"LoadRange","args":{"start":0,"end":40}}}}"#).unwrap();
}

fn load_library(core: &Core) {
    core.dispatch(r#"{"field":"library","action":"Load","args":{"model":"LibraryWithFilters","args":{"request":{"sort":"name"}}}}"#).unwrap();
}

fn add(core: &Core, id: &str) {
    core.dispatch(
        &json!({
            "action":"Ctx","args":{"action":"AddToLibrary","args":meta(id)}
        })
        .to_string(),
    )
    .unwrap();
}

fn board_rows(board: &Value) -> impl Iterator<Item = &Value> {
    board["catalogs"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|row| row.get(0))
}

fn wait_for_state(core: &Core, field: &str, ready: impl Fn(&Value) -> bool) -> Value {
    let end = Instant::now() + LIMIT;
    loop {
        let value = state(core, field);
        if ready(&value) {
            return value;
        }
        assert!(
            Instant::now() < end,
            "{field} did not reach the expected state: {value}"
        );
        thread::sleep(Duration::from_millis(5));
    }
}

fn shows_title(board: &Value, id: &str) -> bool {
    board_rows(board)
        .any(|row| row["content"]["type"] == "Ready" && row["content"]["content"][0]["id"] == id)
}

#[test]
fn first_launch_shows_builtin_addons_and_home_titles() {
    let _guard = reserve_core();
    let folder = Folder::new();
    let (events, received) = mpsc::channel();
    let host = Arc::new(MemoryHost {
        fetch: Box::new(|request, answer| {
            if request.url.contains("/catalog/") {
                assert_eq!(request.method, "GET");
                assert!(request.body.is_none());
                answer.respond(201, catalog("tt-home"));
            } else {
                answer.error("Unavailable in the test".to_owned());
            }
        }),
        event: Box::new(move |event| {
            let _ = events.send(event);
        }),
    });
    let core = Core::start(&folder.0, host).unwrap();
    let profile = state(&core, "ctx");
    assert_eq!(profile["profile"]["addons"], json!(&*OFFICIAL_ADDONS));
    // All the lists of somebody new come from our engine.
    assert!(core.set_films(Some("http://127.0.0.1:52001/films/en/manifest.json")));
    load_home(&core);
    wait_for_state(&core, "board", |board| shows_title(board, "tt-home"));
    core.stop();
    assert!(received
        .try_iter()
        .map(|event| serde_json::from_str::<Value>(&event).unwrap())
        .any(|event| event["name"] == "NewState"
            && event["args"].as_array().unwrap().contains(&json!("board"))));
}

#[test]
fn saved_titles_return_after_reopening_the_library() {
    let _guard = reserve_core();
    let folder = Folder::new();
    let core = Core::start(&folder.0, offline()).unwrap();
    add(&core, "tt-original");
    core.stop();

    let core = Core::start(&folder.0, offline()).unwrap();
    load_library(&core);
    assert_eq!(state(&core, "library")["catalog"][0]["_id"], "tt-original");

    let count = LIBRARY_RECENT_COUNT + 14;
    for index in 0..count {
        add(&core, &format!("tt{index:04}"));
    }
    core.stop();

    let core = Core::start(&folder.0, offline()).unwrap();
    add(&core, "tt-after");
    core.stop();

    let core = Core::start(&folder.0, offline()).unwrap();
    load_library(&core);
    let page = loop {
        let page = state(&core, "library");
        if page["selectable"]["next_page"].is_null() {
            break page;
        }
        core.dispatch(
            r#"{"field":"library","action":"LibraryWithFilters","args":{"action":"LoadNextPage"}}"#,
        )
        .unwrap();
    };
    let items = page["catalog"].as_array().unwrap();
    let ids: BTreeSet<_> = items
        .iter()
        .map(|item| item["_id"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(items.len(), count + 2);
    let expected = (0..count)
        .map(|index| format!("tt{index:04}"))
        .chain(["tt-original".to_owned(), "tt-after".to_owned()])
        .collect();
    assert_eq!(ids, expected);
    core.stop();
}

fn seed_addons(folder: &Folder, names: &[&str]) {
    let mut profile = json!(Profile::default());
    profile["addons"] = json!(names
        .iter()
        .map(|name| json!({
            "transportUrl": format!("https://{name}.test/manifest.json"),
            "manifest": {
                "id": name, "name": name, "version":"1.0.0", "resources":["catalog"],
                "types": ["movie"], "catalogs":[{"id":name,"type":"movie","name":name}]
            }
        }))
        .collect::<Vec<_>>());
    folder.seed("profile", profile.to_string());
    folder.seed("schema_version", SCHEMA_VERSION.to_string());
}

#[test]
fn broken_addons_show_errors_while_working_addons_show_titles() {
    let _guard = reserve_core();
    let folder = Folder::new();
    let names = [
        "network",
        "status",
        "invalid",
        "dropped",
        "oversized",
        "good",
        "typed",
    ];
    seed_addons(&folder, &names);
    let host = memory(|request, answer| {
        let uri = request.url.parse::<http::Uri>().unwrap();
        match uri.host().unwrap() {
            "network.test" => answer.error("Connection failed".to_owned()),
            "status.test" => answer.respond(500, "unavailable".to_owned()),
            "invalid.test" => answer.respond(200, "not JSON".to_owned()),
            "dropped.test" => drop(answer),
            "oversized.test" => answer.respond(200, "x".repeat(64 * 1024 * 1024 + 1)),
            "good.test" => answer.respond(200, catalog("tt-good")),
            "typed.test" => answer.respond(500, catalog("tt-typed")),
            _ => answer.error("Unavailable in the test".to_owned()),
        }
    });
    let core = Core::start(&folder.0, host).unwrap();
    load_home(&core);
    let board = wait_for_state(&core, "board", |board| {
        let rows: Vec<_> = board_rows(board).collect();
        rows.len() == names.len()
            && rows
                .iter()
                .all(|row| matches!(row["content"]["type"].as_str(), Some("Ready" | "Err")))
    });
    let errors: BTreeMap<_, _> = board_rows(&board)
        .filter(|row| row["content"]["type"] == "Err")
        .map(|row| {
            (
                row["request"]["path"]["id"].as_str().unwrap(),
                row["content"]["content"]["content"]["message"]
                    .as_str()
                    .unwrap(),
            )
        })
        .collect();
    assert_eq!(errors.len(), 5);
    assert!(errors["network"].contains("Connection failed"));
    assert!(errors["status"].contains("Unexpected HTTP status code 500"));
    assert!(errors["invalid"].contains("line 1 column"));
    assert!(errors["dropped"].contains("Host dropped the answer"));
    assert!(errors["oversized"].contains("Response body too large"));
    assert!(shows_title(&board, "tt-good"));
    assert!(shows_title(&board, "tt-typed"));
    core.stop();
}

#[test]
fn a_damaged_library_prevents_launch_and_its_bytes_are_preserved() {
    let _guard = reserve_core();
    let folder = Folder::new();
    folder.seed("schema_version", SCHEMA_VERSION.to_string());
    for broken in [b"{broken".as_slice(), br#"{"uid":null}"#.as_slice()] {
        folder.seed("library_recent", broken);
        let before = folder.files();
        assert!(matches!(
            Core::start(&folder.0, offline()),
            Err(StartError::Storage(EnvError::StorageReadError(_)))
        ));
        assert_eq!(folder.files(), before);
    }
}

#[test]
fn a_corrupt_legacy_cache_is_preserved_when_an_upgrade_would_reset_it() {
    let _guard = reserve_core();
    let folder = Folder::new();
    folder.seed("schema_version", b"7");
    folder.seed("streams", br#"{"uid":null,"items":"damaged"}"#);
    let before = folder.files();
    assert!(matches!(
        Core::start(&folder.0, offline()),
        Err(StartError::Storage(EnvError::StorageSchemaVersionUpgrade(error)))
            if matches!(*error, EnvError::StorageReadError(_))
    ));
    assert_eq!(folder.files(), before);
}

#[test]
fn an_older_library_migrates_without_losing_titles() {
    let _guard = reserve_core();
    let folder = Folder::new();
    let core = Core::start(&folder.0, offline()).unwrap();
    add(&core, "tt-existing");
    core.stop();
    folder.seed("schema_version", (SCHEMA_VERSION - 1).to_string());
    let core = Core::start(&folder.0, offline()).unwrap();
    load_library(&core);
    assert_eq!(state(&core, "library")["catalog"][0]["_id"], "tt-existing");
    core.stop();
    assert_eq!(
        fs::read_to_string(folder.file("schema_version")).unwrap(),
        SCHEMA_VERSION.to_string()
    );
}

/// The lists of films on Home, as they are now.
fn films_on(board: &Value) -> Vec<&Value> {
    let lists = board["catalogs"].as_array().unwrap().iter();
    lists
        .flat_map(|pages| pages.as_array().unwrap())
        .filter(|page| {
            page["request"]["base"]
                .as_str()
                .unwrap()
                .contains("cinemeta")
        })
        .map(|page| &page["content"]["type"])
        .collect()
}

fn are_all(films: &[&Value], state: &str) -> bool {
    !films.is_empty() && films.iter().all(|film| *film == state)
}

#[test]
fn films_come_only_from_the_engine() {
    let _guard = reserve_core();
    let folder = Folder::new();
    let engine_is_there = Arc::new(AtomicBool::new(true));
    let others = Arc::new(Mutex::new(Vec::new()));
    let host = || {
        let (answers, others) = (engine_is_there.clone(), others.clone());
        memory(move |request, answer| {
            if request
                .url
                .starts_with("http://127.0.0.1:52001/films/ar/catalog/")
            {
                if answers.load(Ordering::SeqCst) {
                    return answer.respond(200, catalog("tt-engine"));
                }
            } else {
                others.lock().unwrap().push(request.url.to_owned());
            }
            answer.error("Unavailable in the test".to_owned());
        })
    };
    let engine = Some("http://127.0.0.1:52001/films/ar/manifest.json");

    // Home opens before the engine is up, and waits for it.
    let core = Core::start(&folder.0, host()).unwrap();
    load_home(&core);
    wait_for_state(&core, "board", |board| are_all(&films_on(board), "Loading"));
    assert!(core.set_films(engine));
    wait_for_state(&core, "board", |board| shows_title(board, "tt-engine"));
    core.stop();

    // The next start waits as well: the address was for the engine of that time.
    engine_is_there.store(false, Ordering::SeqCst);
    let core = Core::start(&folder.0, host()).unwrap();
    load_home(&core);
    wait_for_state(&core, "board", |board| are_all(&films_on(board), "Loading"));
    assert!(core.set_films(engine));
    wait_for_state(&core, "board", |board| are_all(&films_on(board), "Err"));
    core.stop();

    let core = Core::start(&folder.0, host()).unwrap();
    assert!(!core.set_films(Some("http://192.168.1.2:52001/films/ar/manifest.json")));
    load_home(&core);
    wait_for_state(&core, "board", |board| are_all(&films_on(board), "Err"));
    core.stop();

    let others = others.lock().unwrap();
    assert!(
        !others.iter().any(|url| url.contains("cinemeta")),
        "{others:?}"
    );
}

#[test]
fn a_save_that_the_power_cut_leaves_nothing_behind() {
    let _guard = reserve_core();
    let folder = Folder::new();
    let core = Core::start(&folder.0, offline()).unwrap();
    add(&core, "tt-kept");
    core.stop();
    let before = folder.files();
    fs::write(folder.0.join("write-1-2.tmp"), b"{\"half").unwrap();
    let core = Core::start(&folder.0, offline()).unwrap();
    load_library(&core);
    assert_eq!(state(&core, "library")["catalog"][0]["_id"], "tt-kept");
    core.stop();
    assert!(folder.files().keys().eq(before.keys()));
}

#[test]
fn a_newer_library_schema_prevents_launch_and_preserves_all_files() {
    let _guard = reserve_core();
    let folder = Folder::new();
    folder.seed("schema_version", (SCHEMA_VERSION + 1).to_string());
    folder.seed("library", b"leave these bytes alone");
    let before = folder.files();
    assert!(matches!(
        Core::start(&folder.0, offline()),
        Err(StartError::Storage(EnvError::StorageSchemaVersionDowngrade(from, to)))
            if from == SCHEMA_VERSION + 1 && to == SCHEMA_VERSION
    ));
    assert_eq!(folder.files(), before);
}

#[test]
fn unknown_fields_and_malformed_actions_are_reported() {
    let _guard = reserve_core();
    let folder = Folder::new();
    let core = Core::start(&folder.0, offline()).unwrap();
    for action in [
        "{",
        "[]",
        "{}",
        r#"{"action":"madeUp"}"#,
        r#"{"field":"calendar","action":"Unload"}"#,
    ] {
        assert!(matches!(
            core.dispatch(action),
            Err(DispatchError::InvalidAction)
        ));
    }
    assert!(matches!(
        core.dispatch(r#"{"field":"board","action":"Ctx","args":{"action":"Logout"}}"#),
        Err(DispatchError::UnsupportedAction)
    ));
    assert!(core.state("calendar").is_err());
    assert!(core.state(r#""board""#).is_err());
    assert!(core.state("board").is_ok());
    core.stop();
}

fn with_deadline(test: impl FnOnce() + Send + 'static) {
    let (done, finished) = mpsc::channel();
    let thread = thread::spawn(move || {
        test();
        let _ = done.send(());
    });
    match finished.recv_timeout(LIMIT) {
        Err(mpsc::RecvTimeoutError::Timeout) => panic!("core did not finish before the deadline"),
        _ => thread.join().unwrap(),
    }
}

#[test]
fn home_stays_responsive_to_many_callers_while_answers_arrive() {
    let _guard = reserve_core();
    with_deadline(|| {
        let folder = Folder::new();
        seed_addons(&folder, &["home"]);
        let (replies, pending) = mpsc::channel::<Answer>();
        let core = Arc::new(
            Core::start(
                &folder.0,
                memory(move |request, answer| {
                    if request.url.contains("/catalog/") {
                        replies.send(answer).unwrap();
                    }
                }),
            )
            .unwrap(),
        );
        load_home(&core);
        let answer = pending.recv_timeout(LIMIT).unwrap();
        let barrier = std::sync::Barrier::new(9);
        thread::scope(|scope| {
            let barrier = &barrier;
            for _ in 0..8 {
                let core = &core;
                scope.spawn(move || {
                    barrier.wait();
                    for _ in 0..40 {
                        load_library(core);
                        assert!(state(core, "library")["selected"].is_object());
                        assert!(state(core, "board")["catalogs"].is_array());
                    }
                });
            }
            barrier.wait();
            answer.respond(200, catalog("tt-arrived"));
        });
        wait_for_state(&core, "board", |board| shows_title(board, "tt-arrived"));
        Arc::into_inner(core).unwrap().stop();
    });
}

struct ThreadProbe(Arc<AtomicUsize>);

impl Drop for ThreadProbe {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

thread_local! {
    static PROBE: RefCell<Option<ThreadProbe>> = const { RefCell::new(None) };
}

fn track_thread(live: &Arc<AtomicUsize>) {
    PROBE.with(|probe| {
        probe.borrow_mut().get_or_insert_with(|| {
            live.fetch_add(1, Ordering::SeqCst);
            ThreadProbe(live.clone())
        });
    });
}

#[test]
fn reopening_twenty_times_joins_threads_and_ignores_old_answers() {
    let _guard = reserve_core();
    with_deadline(|| {
        let folder = Folder::new();
        seed_addons(&folder, &["home"]);
        let live = Arc::new(AtomicUsize::new(0));
        let mut late: Option<Answer> = None;
        for _ in 0..20 {
            let (answers, pending) = mpsc::channel();
            let (events, received) = mpsc::channel();
            let fetch_threads = live.clone();
            let event_threads = live.clone();
            let host = Arc::new(MemoryHost {
                fetch: Box::new(move |request, answer| {
                    track_thread(&fetch_threads);
                    if request.url.contains("/catalog/") {
                        answers.send(answer).unwrap();
                    }
                }),
                event: Box::new(move |_| {
                    track_thread(&event_threads);
                    let _ = events.send(());
                }),
            });
            let core = Core::start(&folder.0, host).unwrap();
            assert!(matches!(
                Core::start(&folder.0, offline()),
                Err(StartError::AlreadyRunning)
            ));
            load_home(&core);
            let answer = pending.recv_timeout(LIMIT).unwrap();
            received.recv_timeout(LIMIT).unwrap();
            assert_eq!(live.load(Ordering::SeqCst), 2);
            if let Some(old) = late.take() {
                old.respond(200, catalog("tt-from-the-old-core"));
                let until = Instant::now() + Duration::from_millis(20);
                while Instant::now() < until {
                    assert!(board_rows(&state(&core, "board"))
                        .all(|row| row["content"]["type"] == "Loading"));
                    thread::sleep(Duration::from_millis(2));
                }
            }
            core.stop();
            assert_eq!(live.load(Ordering::SeqCst), 0);
            late = Some(answer);
        }
    });
}

#[test]
fn storage_keys_with_paths_and_device_names_stay_inside_the_folder() {
    let folder = Folder::new();
    let private = folder.0.join("private");
    let storage = storage::Storage::new(&private).unwrap();
    storage.finish_migration().unwrap();
    for (index, key) in [
        "..",
        "../outside",
        r"..\outside",
        "a/b",
        r"a\b",
        "CON",
        "con",
        "NUL.txt",
    ]
    .into_iter()
    .enumerate()
    {
        storage
            .write(key.to_owned(), Some(serde_json::to_vec(&index).unwrap()))
            .unwrap();
        assert_eq!(storage.get::<usize>(key).unwrap(), Some(index));
    }
    assert_eq!(fs::read_dir(&folder.0).unwrap().count(), 1);
    assert_eq!(fs::read_dir(private).unwrap().count(), 8);
}
