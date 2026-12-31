use crate::{
    constants::{
        LIBRARY_RECENT_COUNT, LIBRARY_RECENT_STORAGE_KEY, LIBRARY_STORAGE_KEY, SCHEMA_VERSION,
        SCHEMA_VERSION_STORAGE_KEY,
    },
    models::ctx::Ctx,
    runtime::{
        msg::{Action, ActionCtx},
        Env, EnvError, EnvFutureExt, Runtime, RuntimeAction, RuntimeEvent,
    },
    types::{
        api::{APIResult, AuthRequest, AuthResponse, LibraryItemsResponse},
        content_settings::ContentSettingsBucket,
        events::DismissedEventsBucket,
        library::{InStorage, LibraryBucket, LibraryItem, LibrarySaves},
        notifications::NotificationsBucket,
        profile::{Auth, AuthKey, Profile, User, UID},
        resource::MetaItemPreview,
        search_history::SearchHistoryBucket,
        server_urls::ServerUrlsBucket,
        stream_presets::StreamPresetsBucket,
        streams::StreamsBucket,
    },
    unit_tests::{
        Request, TestEnv, FETCH_HANDLER, FULL_FOR, IS_STORAGE_SLOW, NOW, REQUESTS, STORAGE,
        WRITES_LEFT,
    },
};
use chrono::{Duration, TimeZone, Utc};
use futures::{channel::mpsc::Receiver, future, FutureExt};
use std::{any::Any, collections::BTreeSet};
use stremio_derive::Model;

#[derive(Model, Clone, Default)]
#[model(TestEnv)]
struct TestModel {
    ctx: Ctx,
}

/// The first one is the oldest.
fn titles(count: usize) -> Vec<LibraryItem> {
    let start = Utc.with_ymd_and_hms(2020, 1, 1, 0, 0, 0).unwrap();
    (0..count)
        .map(|index| LibraryItem {
            id: format!("tt{index}"),
            name: format!("Title {index}"),
            r#type: "movie".to_owned(),
            poster: None,
            poster_shape: Default::default(),
            removed: false,
            temp: false,
            ctime: None,
            mtime: start + Duration::hours(index as i64),
            state: Default::default(),
            behavior_hints: Default::default(),
        })
        .collect()
}

fn put_for(uid: UID, key: &str, items: Vec<LibraryItem>) {
    let bucket = LibraryBucket::new(uid, items);
    STORAGE
        .write()
        .unwrap()
        .insert(key.to_owned(), serde_json::to_string(&bucket).unwrap());
}

fn put(key: &str, items: Vec<LibraryItem>) {
    put_for(None, key, items);
}

fn read(key: &str) -> Option<LibraryBucket> {
    let storage = STORAGE.read().unwrap();
    storage
        .get(key)
        .map(|data| serde_json::from_str(data).unwrap())
}

/// What the next start finds.
fn load(uid: UID) -> (LibraryBucket, LibrarySaves) {
    LibraryBucket::from_storage(
        uid,
        read(LIBRARY_RECENT_STORAGE_KEY),
        read(LIBRARY_STORAGE_KEY),
    )
}

fn saved() -> BTreeSet<String> {
    load(None).0.items.into_keys().collect()
}

fn ids_of(titles: &[LibraryItem]) -> BTreeSet<String> {
    titles.iter().map(|title| title.id.to_owned()).collect()
}

struct App {
    runtime: Runtime<TestEnv, TestModel>,
    events: Receiver<RuntimeEvent<TestEnv, TestModel>>,
}

fn start_as(profile: Profile) -> App {
    let (library, library_saves) = load(profile.uid());
    let mut ctx = Ctx::new(
        profile,
        library,
        StreamsBucket::default(),
        ContentSettingsBucket::default(),
        StreamPresetsBucket::default(),
        ServerUrlsBucket::new::<TestEnv>(None),
        NotificationsBucket::new::<TestEnv>(None, vec![]),
        SearchHistoryBucket::default(),
        DismissedEventsBucket::default(),
    );
    ctx.library_saves = library_saves;
    let (runtime, events) = Runtime::new(TestModel { ctx }, vec![], 1000);
    App { runtime, events }
}

fn start() -> App {
    start_as(Profile::default())
}

fn account() -> Profile {
    Profile {
        auth: Some(Auth {
            key: AuthKey("key".to_owned()),
            user: User {
                id: "account".into(),
                ..Default::default()
            },
        }),
        ..Default::default()
    }
}

fn leave_the_network() {
    *FETCH_HANDLER.write().unwrap() =
        Box::new(|_| future::err(EnvError::Fetch("no network".to_owned())).boxed_env());
}

fn dispatch(runtime: &Runtime<TestEnv, TestModel>, action: ActionCtx) {
    runtime.dispatch(RuntimeAction {
        field: None,
        action: Action::Ctx(action),
    });
}

/// Adds the title, or changes it. Every change gives it the time of the clock.
fn change_now(runtime: &Runtime<TestEnv, TestModel>, id: &str) {
    let muted = || {
        let model = runtime.model().unwrap();
        let title = model.ctx.library.items.get(id);
        title.map(|title| title.state.no_notif)
    };
    let before = muted();
    dispatch(
        runtime,
        match before {
            Some(is_muted) => ActionCtx::ToggleLibraryItemNotifications(id.to_owned(), !is_muted),
            None => ActionCtx::AddToLibrary(MetaItemPreview {
                id: id.to_owned(),
                name: id.to_owned(),
                r#type: "movie".to_owned(),
                ..Default::default()
            }),
        },
    );
    assert_ne!(muted(), before);
}

/// All of them before the storage has its turn.
fn change_all(App { runtime, events }: &mut App, ids: &[String]) {
    TestEnv::run(|| ids.iter().for_each(|id| change_now(runtime, id)));
    while let Ok(Some(_)) = events.try_next() {}
}

fn change(app: &mut App, id: &str) {
    change_all(app, &[id.to_owned()]);
}

fn wait_an_hour() {
    let mut now = NOW.write().unwrap();
    *now += Duration::hours(1);
}

fn fill(key: Option<&'static str>) {
    *FULL_FOR.write().unwrap() = key;
}

#[test]
fn a_full_storage_loses_no_title() {
    let all = titles(LIBRARY_RECENT_COUNT + 2);
    for full in [
        None,
        Some(LIBRARY_RECENT_STORAGE_KEY),
        Some(LIBRARY_STORAGE_KEY),
    ] {
        // As the core leaves them, and as something else can put them there before a start.
        for in_other in [2, LIBRARY_RECENT_COUNT + 1] {
            let _env_mutex = TestEnv::reset().expect("Should have exclusive lock to TestEnv");
            *NOW.write().unwrap() = Utc.with_ymd_and_hms(2030, 1, 1, 0, 0, 0).unwrap();
            put(LIBRARY_STORAGE_KEY, all[..in_other].to_vec());
            put(LIBRARY_RECENT_STORAGE_KEY, all[in_other..].to_vec());
            let mut app = start();
            fill(full);
            // The oldest one goes from the one part to the other, and is played on after that.
            for id in ["tt0", "tt0", "tt1", "tt1", "tt0"] {
                change(&mut app, id);
                wait_an_hour();
                assert_eq!(saved(), ids_of(&all), "{full:?} {in_other} {id}");
            }
        }
    }
}

#[test]
fn titles_with_the_same_time_are_not_lost() {
    // As a tool writes them that brings a whole list.
    let time = Utc.with_ymd_and_hms(2020, 1, 1, 0, 0, 0).unwrap();
    let all = titles(LIBRARY_RECENT_COUNT + 100)
        .into_iter()
        .map(|title| LibraryItem {
            mtime: time,
            ..title
        })
        .collect::<Vec<_>>();
    let _env_mutex = TestEnv::reset().expect("Should have exclusive lock to TestEnv");
    *NOW.write().unwrap() = Utc.with_ymd_and_hms(2030, 1, 1, 0, 0, 0).unwrap();
    put(LIBRARY_STORAGE_KEY, all[LIBRARY_RECENT_COUNT..].to_vec());
    put(
        LIBRARY_RECENT_STORAGE_KEY,
        all[..LIBRARY_RECENT_COUNT].to_vec(),
    );
    for index in [0, 250, 1, 251, 2] {
        let mut app = start();
        change(&mut app, &all[index].id);
        assert_eq!(saved(), ids_of(&all), "{index}");
    }
}

/// Changes, starts, a storage that is full now and then and an app that is closed at any moment, in many orders. The next
/// start has to find every title, never older than it was, and all as they are when there is room.
#[test]
fn the_storage_has_the_whole_library_at_any_moment() {
    let mut seed = 7_u64;
    let mut any = move |count: usize| {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (seed >> 33) as usize % count
    };
    for (count, more) in [
        (LIBRARY_RECENT_COUNT - 3, 6),
        (LIBRARY_RECENT_COUNT + 30, 3),
    ] {
        for round in 0..12 {
            let _env_mutex = TestEnv::reset().expect("Should have exclusive lock to TestEnv");
            *NOW.write().unwrap() = Utc.with_ymd_and_hms(2030, 1, 1, 0, 0, 0).unwrap();
            *IS_STORAGE_SLOW.write().unwrap() = true;
            put(LIBRARY_STORAGE_KEY, titles(count));
            let mut app = start();
            for step in 0..60 {
                let place = format!("{count} {round} {step}");
                // As the app joins something newer from outside before a start.
                if any(10) == 0 {
                    wait_an_hour();
                    let mut library = read(LIBRARY_STORAGE_KEY).unwrap_or_default();
                    let recent = read(LIBRARY_RECENT_STORAGE_KEY).unwrap_or_default();
                    for mut title in recent.items.into_values().take(any(5)) {
                        title.mtime = TestEnv::now();
                        title.state.times_watched += 1;
                        library.items.insert(title.id.to_owned(), title);
                    }
                    put(LIBRARY_STORAGE_KEY, library.items.into_values().collect());
                    app = start();
                }
                if any(12) == 0 {
                    app = start();
                }
                // Many have the same time.
                if any(3) == 0 {
                    wait_an_hour();
                }
                let before = load(None).0;
                let full = [
                    None,
                    None,
                    None,
                    Some(LIBRARY_RECENT_STORAGE_KEY),
                    Some(LIBRARY_STORAGE_KEY),
                ][any(5)];
                let writes_left = (any(5) == 0).then(|| any(6));
                fill(full);
                *WRITES_LEFT.write().unwrap() = writes_left;
                let ids = (0..=any(4))
                    .map(|_| format!("tt{}", any(count + more)))
                    .collect::<Vec<_>>();
                change_all(&mut app, &ids);
                fill(None);
                *WRITES_LEFT.write().unwrap() = None;

                let after = load(None).0;
                for (id, title) in &before.items {
                    let is_here = after
                        .items
                        .get(id)
                        .is_some_and(|now| now.mtime >= title.mtime);
                    assert!(is_here, "{place} {id} {full:?} {writes_left:?} {ids:?}");
                }
                if writes_left.is_some() {
                    app = start();
                } else if full.is_none() {
                    let model = app.runtime.model().unwrap();
                    assert!(after == model.ctx.library, "{place} {ids:?}");
                }
            }
        }
    }
}

#[test]
fn two_changes_at_once_are_both_saved() {
    let all = titles(LIBRARY_RECENT_COUNT - 1);
    for writes in 0..6 {
        let _env_mutex = TestEnv::reset().expect("Should have exclusive lock to TestEnv");
        *IS_STORAGE_SLOW.write().unwrap() = true;
        put(LIBRARY_RECENT_STORAGE_KEY, all.to_owned());
        let mut app = start();
        *WRITES_LEFT.write().unwrap() = Some(writes);
        change_all(&mut app, &["new1".to_owned(), "new2".to_owned()]);
        assert!(ids_of(&all).is_subset(&saved()), "{writes}");
        if writes == 5 {
            assert_eq!(saved().len(), LIBRARY_RECENT_COUNT + 1);
        }
    }
}

#[test]
fn a_title_without_room_does_not_stop_the_others() {
    let all = titles(LIBRARY_RECENT_COUNT + 1);
    let _env_mutex = TestEnv::reset().expect("Should have exclusive lock to TestEnv");
    *NOW.write().unwrap() = Utc.with_ymd_and_hms(2030, 1, 1, 0, 0, 0).unwrap();
    put(LIBRARY_STORAGE_KEY, all[..1].to_vec());
    put(LIBRARY_RECENT_STORAGE_KEY, all[1..].to_vec());
    let mut app = start();
    fill(Some(LIBRARY_STORAGE_KEY));
    change(&mut app, "new");
    change(&mut app, "tt5");
    assert_eq!(saved(), ids_of(&all));
    assert!(load(None).0.items["tt5"].state.no_notif);
    // The next one that has room takes it along.
    fill(None);
    change(&mut app, "tt6");
    assert!(saved().contains("new"));
}

/// A version that got only to the bigger part must not go back to the older one in the smaller part.
#[test]
fn a_version_is_never_older_than_it_was() {
    let _env_mutex = TestEnv::reset().expect("Should have exclusive lock to TestEnv");
    *NOW.write().unwrap() = Utc.with_ymd_and_hms(2030, 1, 1, 0, 0, 0).unwrap();
    let all = titles(LIBRARY_RECENT_COUNT + 1);
    put(LIBRARY_STORAGE_KEY, all[..1].to_vec());
    put(LIBRARY_RECENT_STORAGE_KEY, all[1..].to_vec());
    let mut app = start();
    fill(Some(LIBRARY_RECENT_STORAGE_KEY));
    change(&mut app, "tt5");
    wait_an_hour();
    let others = (0..LIBRARY_RECENT_COUNT)
        .map(|index| format!("new{index}"))
        .collect::<Vec<_>>();
    change_all(&mut app, &others);
    let before = load(None).0.items["tt5"].to_owned();
    assert!(before.state.no_notif);
    wait_an_hour();
    change(&mut app, "tt5");
    assert!(load(None).0.items["tt5"].mtime >= before.mtime);
}

/// The same titles are in the storage already, but as those of somebody else.
#[test]
fn an_account_gets_all_of_its_titles() {
    let uid = account().uid();
    for writes in 0..12 {
        let _env_mutex = TestEnv::reset().expect("Should have exclusive lock to TestEnv");
        let mut all = titles(LIBRARY_RECENT_COUNT + 30);
        *FETCH_HANDLER.write().unwrap() = Box::new({
            let all = all.to_owned();
            move |Request { url, .. }| {
                let response: Box<dyn Any + Send> = if url.ends_with("/login") {
                    let Auth { key, user } = account().auth.unwrap();
                    Box::new(APIResult::Ok(AuthResponse { key, user }))
                } else if url.ends_with("/datastoreGet") {
                    Box::new(APIResult::Ok(LibraryItemsResponse(all.to_owned())))
                } else {
                    return future::err(EnvError::Fetch("no network".to_owned())).boxed_env();
                };
                future::ok(response).boxed_env()
            }
        });
        put(LIBRARY_RECENT_STORAGE_KEY, all.split_off(30));
        put(LIBRARY_STORAGE_KEY, all);
        let App {
            runtime,
            events: _events,
        } = start();
        *WRITES_LEFT.write().unwrap() = Some(writes);
        TestEnv::run(|| {
            dispatch(
                &runtime,
                ActionCtx::Authenticate(AuthRequest::Login {
                    email: "someone@example.com".to_owned(),
                    password: "password".to_owned(),
                    facebook: false,
                }),
            )
        });
        let count = LIBRARY_RECENT_COUNT + 30;
        assert_eq!(runtime.model().unwrap().ctx.library.uid, uid, "{writes}");
        assert_eq!(runtime.model().unwrap().ctx.library.items.len(), count);
        let saved = load(uid.to_owned()).0.items.len();
        assert!([0, count].contains(&saved), "{writes} {saved}");
        assert!(writes < 11 || saved == count);
    }
}

#[test]
fn another_person_starts_with_nothing_of_the_one_before() {
    let _env_mutex = TestEnv::reset().expect("Should have exclusive lock to TestEnv");
    leave_the_network();
    *IS_STORAGE_SLOW.write().unwrap() = true;
    let uid: UID = Some("account".into());
    let mut all = titles(LIBRARY_RECENT_COUNT + 30);
    put_for(
        uid.to_owned(),
        LIBRARY_RECENT_STORAGE_KEY,
        all.split_off(30),
    );
    put_for(uid.to_owned(), LIBRARY_STORAGE_KEY, all);
    let App {
        runtime,
        events: _events,
    } = start_as(account());
    TestEnv::run(|| {
        change_now(&runtime, "tt0");
        dispatch(&runtime, ActionCtx::Logout);
        change_now(&runtime, "tt0");
        change_now(&runtime, "new");
    });
    assert_eq!(
        saved(),
        BTreeSet::from(["new".to_owned(), "tt0".to_owned()])
    );
    assert!(load(uid).0.items.is_empty());
}

#[test]
fn an_account_does_not_get_the_marks_that_wait() {
    let _env_mutex = TestEnv::reset().expect("Should have exclusive lock to TestEnv");
    leave_the_network();
    let mut title = titles(1).remove(0);
    title.state.other_marks = vec!["tt0:1:1:1:eJxjBAAAAgAC".parse().unwrap()];
    put_for(Some("account".into()), LIBRARY_STORAGE_KEY, vec![title]);
    let mut app = start_as(account());
    change(&mut app, "tt0");
    let requests = REQUESTS.read().unwrap();
    assert!(requests.iter().any(|request| request.body.contains("tt0")));
    assert!(requests
        .iter()
        .all(|request| !request.body.contains("otherMarks")));
    let library = load(Some("account".into())).0;
    assert_eq!(library.items["tt0"].state.other_marks.len(), 1);
}

#[test]
fn a_small_library_stays_when_it_has_no_room() {
    let all = titles(3);
    let _env_mutex = TestEnv::reset().expect("Should have exclusive lock to TestEnv");
    put(LIBRARY_STORAGE_KEY, all.to_owned());
    let mut app = start();
    fill(Some(LIBRARY_RECENT_STORAGE_KEY));
    change(&mut app, "tt0");
    assert_eq!(saved(), ids_of(&all));
}

#[test]
fn a_missing_schema_version_removes_nothing() {
    let _env_mutex = TestEnv::reset().expect("Should have exclusive lock to TestEnv");
    put(LIBRARY_STORAGE_KEY, titles(3));
    TestEnv::migrate_storage_schema()
        .now_or_never()
        .unwrap()
        .unwrap();
    assert_eq!(saved().len(), 3);
    assert_eq!(
        STORAGE.read().unwrap().get(SCHEMA_VERSION_STORAGE_KEY),
        Some(&SCHEMA_VERSION.to_string())
    );
}

#[test]
fn what_nobody_can_read_is_not_removed() {
    let wrong = r#"{"uid":null,"items":{"tt0":{"_id":"tt0","state":{}}}}"#;
    let _env_mutex = TestEnv::reset().expect("Should have exclusive lock to TestEnv");
    put(LIBRARY_RECENT_STORAGE_KEY, titles(3));
    STORAGE
        .write()
        .unwrap()
        .insert(LIBRARY_STORAGE_KEY.to_owned(), wrong.to_owned());
    let result = TestEnv::migrate_storage_schema().now_or_never().unwrap();
    assert!(result.is_err());
    assert_eq!(read(LIBRARY_RECENT_STORAGE_KEY).unwrap().items.len(), 3);
    let storage = STORAGE.read().unwrap();
    assert_eq!(storage.get(LIBRARY_STORAGE_KEY).unwrap(), wrong);
    assert!(!storage.contains_key(SCHEMA_VERSION_STORAGE_KEY));
}

#[test]
fn a_dropped_save_does_not_let_the_next_one_pass_the_first() {
    let mut saves = LibrarySaves::default();
    let (_, first) = saves.next();
    let (_, dropped) = saves.next();
    drop(dropped);
    let (before_last, _last) = saves.next();
    assert!(before_last.to_owned().now_or_never().is_none());
    first.send(InStorage::default()).unwrap();
    let in_storage = before_last.now_or_never().unwrap();
    assert!(!in_storage.is_whole);
}
