use chrono::{FixedOffset, TimeZone, Utc};

use crate::{
    constants::CATALOG_RESOURCE_NAME,
    models::{
        calendar::{Calendar, FullDate, MonthInfo, YearMonthDate},
        common::{Loadable, ResourceLoadable},
        ctx::Ctx,
    },
    runtime::{
        msg::{Internal, Msg},
        UpdateWithCtx,
    },
    types::{
        addon::{ResourcePath, ResourceRequest, ResourceResponse},
        resource::{MetaItem, MetaItemPreview, Video},
    },
    unit_tests::{TestEnv, LOCAL_TIMEZONE_OFFSET, NOW, SUMMER},
};

fn meta_item(id: &str, released: &[(i32, u32, u32)]) -> MetaItem {
    meta_item_at(id, released, 0)
}

fn meta_item_at(id: &str, released: &[(i32, u32, u32)], hour: u32) -> MetaItem {
    MetaItem {
        preview: MetaItemPreview {
            id: id.to_owned(),
            r#type: "series".to_owned(),
            ..MetaItemPreview::default()
        },
        videos: released
            .iter()
            .enumerate()
            .map(|(index, (year, month, day))| Video {
                id: format!("{id}:{index}"),
                released: Some(
                    Utc.with_ymd_and_hms(*year, *month, *day, hour, 0, 0)
                        .unwrap(),
                ),
                ..Video::default()
            })
            .chain([Video {
                id: format!("{id}:unreleased"),
                ..Video::default()
            }])
            .collect(),
    }
}

/// The videos of every day in January 2024 that has any.
fn january(metas_detailed: Vec<MetaItem>) -> Vec<(u32, Vec<String>)> {
    let request = ResourceRequest {
        base: "https://addon/manifest.json".parse().unwrap(),
        path: ResourcePath {
            resource: CATALOG_RESOURCE_NAME.to_owned(),
            r#type: "series".to_owned(),
            id: "calendarVideosIds".to_owned(),
            extra: vec![],
        },
    };
    let mut calendar = Calendar {
        selected: Some(YearMonthDate {
            month: 1,
            year: 2024,
        }),
        month_info: MonthInfo {
            today: None,
            days: 31,
            first_weekday: 0,
        },
        meta_items: vec![ResourceLoadable {
            request: request.clone(),
            content: Some(Loadable::Loading),
        }],
        ..Default::default()
    };
    let result = Ok(ResourceResponse::MetasDetailed { metas_detailed });

    <Calendar as UpdateWithCtx<TestEnv>>::update(
        &mut calendar,
        &Msg::Internal(Internal::ResourceRequestResult(request, Box::new(result))),
        &Ctx::default(),
    );

    assert_eq!(calendar.items.len(), 31);
    assert_eq!(calendar.items[30].date, FullDate::new(2024, 1, 31));
    calendar
        .items
        .iter()
        .filter(|item| !item.items.is_empty())
        .map(|item| {
            (
                item.date.day,
                item.items
                    .iter()
                    .map(|content| content.video.id.to_owned())
                    .collect(),
            )
        })
        .collect()
}

#[test]
fn calendar_items_group_videos_by_release_day() {
    let _guard = TestEnv::reset().unwrap();
    let days = january(vec![
        meta_item(
            "tt1",
            &[(2024, 1, 15), (2024, 1, 31), (2024, 2, 1), (2023, 12, 15)],
        ),
        meta_item("tt2", &[(2024, 1, 15), (2025, 1, 1)]),
    ]);
    assert_eq!(
        days,
        vec![
            (15, vec!["tt1:0".to_owned(), "tt2:0".to_owned()]),
            (31, vec!["tt1:1".to_owned()])
        ]
    );
}

#[test]
fn calendar_items_stand_on_the_day_of_the_person() {
    let _guard = TestEnv::reset().unwrap();
    let days = || {
        january(vec![
            meta_item("day", &[(2024, 1, 15), (2024, 2, 1)]),
            meta_item_at(
                "evening",
                &[(2024, 1, 15), (2024, 1, 31), (2023, 12, 31)],
                21,
            ),
        ])
        .into_iter()
        .map(|(day, videos)| format!("{day} {}", videos.join(" ")))
        .collect::<Vec<_>>()
    };
    *LOCAL_TIMEZONE_OFFSET.write().unwrap() = FixedOffset::east_opt(3 * 60 * 60).unwrap();
    assert_eq!(days(), ["1 evening:2", "15 day:0", "16 evening:0"]);
    *LOCAL_TIMEZONE_OFFSET.write().unwrap() = FixedOffset::west_opt(8 * 60 * 60).unwrap();
    assert_eq!(days(), ["15 day:0 evening:0", "31 evening:1"]);
}

#[test]
fn calendar_items_in_january_do_not_follow_the_clock_of_july() {
    let _guard = TestEnv::reset().unwrap();
    *NOW.write().unwrap() = Utc.with_ymd_and_hms(2024, 7, 1, 12, 0, 0).unwrap();
    *LOCAL_TIMEZONE_OFFSET.write().unwrap() = FixedOffset::west_opt(5 * 60 * 60).unwrap();
    *SUMMER.write().unwrap() = Some(4..=10);
    let days = january(vec![meta_item_at("night", &[(2024, 1, 15)], 4)]);
    assert_eq!(days, vec![(14, vec!["night:0".to_owned()])]);
}
