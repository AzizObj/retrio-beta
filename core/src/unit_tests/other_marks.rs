use crate::types::{
    library::LibraryItemState,
    resource::{SeriesInfo, Video},
};

/// The number of episodes of every season, the specials first.
fn videos(seasons: &[u32]) -> Vec<Video> {
    let mut videos = seasons
        .iter()
        .enumerate()
        .flat_map(|(season, &episodes)| {
            let season = season as u32;
            (1..=episodes).map(move |episode| Video {
                id: format!("tt1:{season}:{episode}"),
                series_info: Some(SeriesInfo { season, episode }),
                ..Default::default()
            })
        })
        .collect::<Vec<_>>();
    // A title has its specials last, and the marks have them first.
    videos.sort_by_key(|video| match &video.series_info {
        Some(info) if info.season == 0 => (u32::MAX, info.episode),
        Some(info) => (info.season, info.episode),
        None => unreachable!(),
    });
    videos
}

/// What is saved after these were watched, when the list was this one.
fn state(seasons: &[u32], watched: &[&str]) -> LibraryItemState {
    let mut state = LibraryItemState::default();
    let mut bitfield = state.watched_bitfield(&videos(seasons));
    for id in watched {
        bitfield.set_video(id, true);
    }
    state.set_watched(bitfield);
    state
}

/// Two libraries of an older app, that knew only the places.
fn joined(one: &LibraryItemState, other: &LibraryItemState) -> LibraryItemState {
    LibraryItemState {
        watched_videos: None,
        other_marks: other.watched.iter().cloned().collect(),
        ..one.to_owned()
    }
}

fn watched(state: &LibraryItemState, seasons: &[u32]) -> Vec<String> {
    let videos = videos(seasons);
    let bitfield = state.watched_bitfield(&videos);
    videos
        .iter()
        .filter(|video| bitfield.get_video(&video.id))
        .map(|video| video.id.to_owned())
        .collect()
}

#[test]
fn joins_the_marks_of_both() {
    let now = [12, 10, 10];
    // Written when the list was shorter: fewer specials, and a season that was not over. The marks of one list all move
    // by the same number of places, so nothing may have come between them.
    let old = state(&[10, 10, 3], &["tt1:1:1", "tt1:2:3"]);
    let new = state(&now, &["tt1:0:11", "tt1:1:1", "tt1:1:2"]);
    let expected = ["tt1:1:1", "tt1:1:2", "tt1:2:3", "tt1:0:11"];
    assert_eq!(watched(&joined(&old, &new), &now), expected);
    assert_eq!(watched(&joined(&new, &old), &now), expected);
}

#[test]
fn takes_marks_where_there_were_none() {
    let some = state(&[2, 5], &["tt1:1:4"]);
    let none = LibraryItemState::default();
    assert_eq!(watched(&joined(&none, &some), &[2, 5]), ["tt1:1:4"]);
    assert_eq!(watched(&joined(&some, &none), &[2, 5]), ["tt1:1:4"]);
}

#[test]
fn keeps_the_marks_of_both_with_an_older_list() {
    let long = state(&[0, 20], &["tt1:1:2", "tt1:1:20"]);
    let short = state(&[0, 5], &["tt1:1:5"]);
    for state in [joined(&long, &short), joined(&short, &long)] {
        assert_eq!(watched(&state, &[0, 5]), ["tt1:1:2", "tt1:1:5"]);
        // Saved again with that list, and read with the whole one.
        let mut saved = state.to_owned();
        let bitfield = saved.watched_bitfield(&videos(&[0, 5]));
        saved.set_watched(bitfield);
        assert_eq!(
            watched(&saved, &[0, 20]),
            ["tt1:1:2", "tt1:1:5", "tt1:1:20"]
        );
    }
}

#[test]
fn are_one_after_the_next_change() {
    let list = [0, 5];
    let mut state = joined(
        &state(&list, &["tt1:1:1"]),
        &state(&list, &["tt1:1:1", "tt1:1:3"]),
    );
    // Taking a mark away takes it away for good.
    let mut bitfield = state.watched_bitfield(&videos(&list));
    bitfield.set_video("tt1:1:3", false);
    state.set_watched(bitfield);
    assert!(state.other_marks.is_empty());
    assert_eq!(watched(&state, &list), ["tt1:1:1"]);
}

#[test]
fn wait_for_a_list_that_has_them() {
    let account = state(&[0, 12, 12], &["tt1:1:7", "tt1:2:12"]);
    // Another addon has all of them in one season.
    let mut state = joined(&state(&[0, 24], &["tt1:1:20"]), &account);
    let mut bitfield = state.watched_bitfield(&videos(&[0, 24]));
    bitfield.set_video("tt1:1:21", true);
    state.set_watched(bitfield);
    assert_eq!(state.other_marks.len(), 1);
    assert_eq!(watched(&state, &[0, 24]), ["tt1:1:20", "tt1:1:21"]);
    let seen = watched(&state, &[0, 12, 12]);
    assert!(["tt1:1:7", "tt1:2:12"]
        .iter()
        .all(|id| seen.contains(&id.to_string())));
}

#[test]
fn the_only_marks_wait_as_well() {
    let mut state = state(&[0, 2, 1], &["tt1:2:1"]);
    let mut bitfield = state.watched_bitfield(&videos(&[0, 3]));
    bitfield.set_video("tt1:1:3", true);
    state.set_watched(bitfield);
    assert_eq!(watched(&state, &[0, 3]), ["tt1:1:3"]);
    assert_eq!(watched(&state, &[0, 3, 1]), ["tt1:1:3", "tt1:2:1"]);
    // From one list to the other and back, there are never more than two.
    for _ in 0..3 {
        for seasons in [&[0, 2, 1][..], &[0, 3][..]] {
            let bitfield = state.watched_bitfield(&videos(seasons));
            state.set_watched(bitfield);
            assert!(state.other_marks.len() <= 1);
        }
    }
    assert_eq!(watched(&state, &[0, 3, 1]), ["tt1:1:3", "tt1:2:1"]);
}

#[test]
fn the_first_marks_wait_as_well() {
    // An addon with one season has no such episode, and is not shorter than the list that these marks were made with.
    let mut state = joined(
        &state(&[0, 1, 1], &["tt1:2:1"]),
        &state(&[0, 3], &["tt1:1:1"]),
    );
    let mut bitfield = state.watched_bitfield(&videos(&[0, 3]));
    bitfield.set_video("tt1:1:3", true);
    state.set_watched(bitfield);
    assert_eq!(state.other_marks.len(), 1);
    assert_eq!(
        watched(&state, &[0, 3, 1]),
        ["tt1:1:1", "tt1:1:3", "tt1:2:1"]
    );
    // With the whole list nothing waits any more.
    let bitfield = state.watched_bitfield(&videos(&[0, 3, 1]));
    state.set_watched(bitfield);
    assert!(state.other_marks.is_empty());
}

#[test]
fn of_two_longer_lists_are_joined_only_once() {
    let mut state = joined(
        &state(&[0, 20], &["tt1:1:20"]),
        &state(&[0, 15], &["tt1:1:3", "tt1:1:15"]),
    );
    let mut bitfield = state.watched_bitfield(&videos(&[0, 5]));
    bitfield.set_video("tt1:1:3", false);
    state.set_watched(bitfield);
    assert!(state.other_marks.is_empty());
    assert_eq!(watched(&state, &[0, 20]), ["tt1:1:15", "tt1:1:20"]);
}

#[test]
fn are_saved_only_when_there_are_some() {
    let one = state(&[0, 5], &["tt1:1:1"]);
    let both = joined(&one, &state(&[0, 5], &["tt1:1:3"]));
    let text = serde_json::to_string(&one).unwrap();
    assert!(!text.contains("otherMarks"));
    let read = serde_json::from_str::<LibraryItemState>(&text).unwrap();
    assert_eq!(serde_json::to_string(&read).unwrap(), text);
    let text = serde_json::to_string(&both).unwrap();
    assert!(text.contains(r#""otherMarks":["tt1:1:3:3:"#));
    let read = serde_json::from_str::<LibraryItemState>(&text).unwrap();
    assert_eq!(serde_json::to_string(&read).unwrap(), text);
    assert_eq!(watched(&read, &[0, 5]), ["tt1:1:1", "tt1:1:3"]);
}

#[test]
fn stay_on_their_episodes_when_the_list_changes() {
    let seen = ["tt1:1:3", "tt1:1:12", "tt1:2:1", "tt1:2:9"];
    let mut state = state(&[2, 12, 10], &seen);
    // Another list has more specials, and counts an episode of the first season as two.
    assert_eq!(watched(&state, &[40, 13, 10]), seen);
    // One that is shorter takes nothing away, also when it was saved in between.
    assert_eq!(watched(&state, &[0, 12, 4]), seen[..3]);
    let mut bitfield = state.watched_bitfield(&videos(&[0, 12, 4]));
    bitfield.set_video("tt1:1:3", false);
    bitfield.set_video("tt1:2:2", true);
    state.set_watched(bitfield);
    assert_eq!(
        watched(&state, &[40, 13, 10]),
        ["tt1:1:12", "tt1:2:1", "tt1:2:2", "tt1:2:9"]
    );
}

#[test]
fn of_an_older_app_join_those_with_names() {
    let list = [0, 12, 10];
    let mut state = LibraryItemState {
        other_marks: state(&list, &["tt1:2:4"]).watched.into_iter().collect(),
        ..state(&[7, 12, 10], &["tt1:1:3"])
    };
    assert_eq!(watched(&state, &list), ["tt1:1:3", "tt1:2:4"]);
    let mut bitfield = state.watched_bitfield(&videos(&list));
    bitfield.set_video("tt1:1:3", false);
    state.set_watched(bitfield);
    assert!(state.other_marks.is_empty());
    assert_eq!(watched(&state, &[40, 12, 10]), ["tt1:2:4"]);
}

#[test]
fn of_an_older_app_get_their_names() {
    let list = [2, 12, 10];
    let mut old = state(&list, &["tt1:1:3", "tt1:2:9"]);
    old.watched_videos = None; // An app that didn't know the names left only the places.
    assert_eq!(watched(&old, &list), ["tt1:1:3", "tt1:2:9"]);
    let bitfield = old.watched_bitfield(&videos(&list));
    old.set_watched(bitfield);
    assert!(old.other_marks.is_empty());
    assert_eq!(watched(&old, &[40, 13, 10]), ["tt1:1:3", "tt1:2:9"]);
}

#[test]
fn without_a_name_wait_for_the_whole_list() {
    let mut old = state(&[0, 12], &["tt1:1:2", "tt1:1:9", "tt1:1:12"]);
    old.watched_videos = None;
    // Without a connection the list can be an old one.
    let mut bitfield = old.watched_bitfield(&videos(&[0, 5]));
    bitfield.set_video("tt1:1:2", false);
    bitfield.set_video("tt1:1:4", true);
    old.set_watched(bitfield);
    assert_eq!(watched(&old, &[0, 12]), ["tt1:1:4", "tt1:1:9", "tt1:1:12"]);
    let bitfield = old.watched_bitfield(&videos(&[0, 12]));
    old.set_watched(bitfield);
    assert!(old.other_marks.is_empty());
}

#[test]
fn that_cannot_be_read_leave_the_library_alone() {
    let mut state = serde_json::to_value(state(&[0, 5], &["tt1:1:3"])).unwrap();
    assert_eq!(
        state["watchedVideos"],
        serde_json::json!([["tt1:1:", 3, 3]])
    );
    state["watchedVideos"] = serde_json::json!([{ "strange": 1 }]);
    let state: LibraryItemState = serde_json::from_value(state).unwrap();
    assert_eq!(watched(&state, &[0, 5]), ["tt1:1:3"]);
}

#[test]
fn that_wait_for_a_name_are_only_those_without_one() {
    let mut state = LibraryItemState {
        watched_videos: None,
        ..state(&[0, 12], &["tt1:1:2", "tt1:1:9", "tt1:1:12"])
    };
    // The list is short at the moment.
    let mut bitfield = state.watched_bitfield(&videos(&[0, 5]));
    bitfield.set_video("tt1:1:4", true);
    state.set_watched(bitfield);
    // Then it is whole again, with two specials before all of the others.
    assert_eq!(
        watched(&state, &[2, 12]),
        ["tt1:1:2", "tt1:1:4", "tt1:1:9", "tt1:1:12"]
    );
    // A new first episode, and one less after the fourth: the marks with a name stay on their episodes.
    let mut other = videos(&[0, 12]);
    other.remove(4);
    let first = SeriesInfo {
        season: 1,
        episode: 0,
    };
    other.insert(
        0,
        Video {
            id: "tt1:1:0".to_owned(),
            series_info: Some(first),
            ..Default::default()
        },
    );
    let bitfield = state.watched_bitfield(&other);
    let marked = other.iter().filter(|video| bitfield.get_video(&video.id));
    assert_eq!(
        marked.map(|video| video.id.as_str()).collect::<Vec<_>>(),
        ["tt1:1:2", "tt1:1:4", "tt1:1:9", "tt1:1:12"]
    );
}

#[test]
fn of_one_video_need_no_list() {
    let list = [0, 5];
    // From an older app, with the places only.
    let mut state = LibraryItemState {
        watched_videos: None,
        ..state(&list, &["tt1:1:2"])
    };
    state.set_watched_video("tt1:1:3");
    state.set_watched_video("tt1:1:9");
    assert_eq!(watched(&state, &list), ["tt1:1:2", "tt1:1:3"]);
    assert_eq!(watched(&state, &[3, 9]), ["tt1:1:2", "tt1:1:3", "tt1:1:9"]);
    let mut state = LibraryItemState::default();
    state.set_watched_video("tt1:1:1");
    assert_eq!(watched(&state, &list), ["tt1:1:1"]);
}

#[test]
fn keep_their_names_when_an_account_gives_them_back() {
    let own = state(&[0, 5], &["tt1:1:2"]);
    let from_account = |state: &LibraryItemState| LibraryItemState {
        watched_videos: None,
        other_marks: vec![],
        ..state.to_owned()
    };
    let mut same = from_account(&own);
    same.keep_videos_of(&own);
    assert_eq!(same, own);
    // Somebody watched on with another app.
    let newer = from_account(&state(&[0, 5], &["tt1:1:2", "tt1:1:3"]));
    let mut taken = newer.to_owned();
    taken.keep_videos_of(&own);
    assert_eq!(taken, newer);
}
