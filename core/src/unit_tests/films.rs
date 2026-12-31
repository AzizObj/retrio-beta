use std::any::Any;

use chrono::{TimeZone, Utc};
use futures::future;
use stremio_derive::Model;

use crate::{
    constants::OFFICIAL_ADDONS,
    models::ctx::Ctx,
    runtime::{
        msg::{Action, ActionCtx},
        EnvError, EnvFutureExt, Runtime, RuntimeAction, TryEnvFuture,
    },
    types::{
        library::LibraryItem,
        profile::Profile,
        resource::{MetaItem, MetaItemPreview},
    },
    unit_tests::{Request, TestEnv, FETCH_HANDLER, NOW, REQUESTS},
};

#[derive(Model, Clone, Debug, Default)]
#[model(TestEnv)]
struct TestModel {
    ctx: Ctx,
}

fn preview(more: serde_json::Value) -> MetaItemPreview {
    let mut item = serde_json::json!({ "id": "tt1", "type": "series", "name": "One" });
    item.as_object_mut()
        .unwrap()
        .extend(more.as_object().unwrap().to_owned());
    serde_json::from_value(item).unwrap()
}

#[test]
fn genres_are_links_beside_the_others() {
    let categories = |item: &MetaItemPreview| {
        let links = item.links.iter();
        links
            .map(|link| format!("{} {}", link.category, link.name))
            .collect::<Vec<_>>()
    };
    let link = |category: &str| serde_json::json!({ "name": "A", "category": category, "url": "https://a.example" });
    let genres = serde_json::json!(["Crime", "Sci-Fi"]);
    let item = preview(serde_json::json!({ "genres": genres, "links": [link("Cast")] }));
    assert_eq!(
        categories(&item),
        ["Cast A", "Genres Crime", "Genres Sci-Fi"]
    );
    let url = item.links[2].url.as_str();
    assert!(
        url.starts_with("stremio:///discover/") && url.ends_with("/series/top?genre=Sci-Fi"),
        "{url}"
    );
    // An addon that has links for them knows better where they lead.
    for category in ["Genres", "genre"] {
        let item = preview(serde_json::json!({ "genres": genres, "links": [link(category)] }));
        assert_eq!(item.links.len(), 1);
    }
    // What was saved comes back the same.
    let saved = serde_json::to_string(&item).unwrap();
    assert_eq!(
        serde_json::from_str::<MetaItemPreview>(&saved).unwrap(),
        item
    );
}

#[test]
fn new_episodes_are_asked_for_again_after_an_error() {
    fn no_films(request: Request) -> TryEnvFuture<Box<dyn Any + Send>> {
        match request.url.starts_with("https://other.example/") {
            true => nothing_new(request),
            false => future::err(EnvError::Fetch("nobody is there".to_owned())).boxed_env(),
        }
    }
    fn nothing_new(_: Request) -> TryEnvFuture<Box<dyn Any + Send>> {
        let nothing = crate::types::addon::ResourceResponse::MetasDetailed {
            metas_detailed: Vec::<MetaItem>::new(),
        };
        future::ok(Box::new(nothing) as Box<dyn Any + Send>).boxed_env()
    }

    let _env = TestEnv::reset().expect("Should have exclusive lock to TestEnv");
    *NOW.write().unwrap() = Utc.with_ymd_and_hms(2026, 12, 29, 9, 0, 0).unwrap();
    let mut model = TestModel::default();
    let films = OFFICIAL_ADDONS[0].to_owned();
    // Somebody else also knows about new episodes, and that one always answers.
    let mut other = films.to_owned();
    other.transport_url = "https://other.example/manifest.json".parse().unwrap();
    model.ctx.profile = Profile {
        addons: vec![films, other],
        ..Default::default()
    };
    let series: LibraryItem = LibraryItem {
        removed: false,
        temp: false,
        ..LibraryItem::from((
            &preview(serde_json::json!({})),
            std::marker::PhantomData::<TestEnv>,
        ))
    };
    model.ctx.library.items.insert(series.id.to_owned(), series);
    let (runtime, _rx) = Runtime::<TestEnv, _>::new(model, vec![], 1000);
    let pull = || {
        let before = REQUESTS.read().unwrap().len();
        let action = Action::Ctx(ActionCtx::PullNotifications);
        TestEnv::run(|| {
            runtime.dispatch(RuntimeAction {
                field: None,
                action,
            })
        });
        REQUESTS.read().unwrap().len() - before
    };

    *FETCH_HANDLER.write().unwrap() = Box::new(no_films);
    assert_eq!([pull(), pull()], [2, 2]);
    *FETCH_HANDLER.write().unwrap() = Box::new(nothing_new);
    assert_eq!([pull(), pull()], [2, 0]);
}
