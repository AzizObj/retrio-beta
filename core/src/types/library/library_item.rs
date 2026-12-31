use std::marker::PhantomData;

use chrono::{DateTime, Duration, Utc};
use itertools::Itertools;
use serde::{Deserialize, Serialize};
use serde_with::{serde_as, DefaultOnError, DefaultOnNull, NoneAsEmptyString};
use stremio_watched_bitfield::{WatchedBitField, WatchedField};
use url::Url;

use crate::{
    runtime::Env,
    types::library::WatchedVideos,
    types::resource::{MetaItem, MetaItemBehaviorHints, MetaItemPreview, PosterShape, Video},
};

pub type LibraryItemId = String;

#[serde_as]
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryItem {
    #[serde(rename = "_id")]
    pub id: LibraryItemId,
    pub name: String,
    pub r#type: String,
    #[serde(default)]
    #[serde_as(deserialize_as = "DefaultOnError<NoneAsEmptyString>")]
    pub poster: Option<Url>,
    #[serde(default)]
    pub poster_shape: PosterShape,
    pub removed: bool,
    pub temp: bool,
    /// Creation time
    #[serde(default, rename = "_ctime")]
    #[serde_as(deserialize_as = "DefaultOnNull<NoneAsEmptyString>")]
    pub ctime: Option<DateTime<Utc>>,
    /// Modification time
    #[serde(rename = "_mtime")]
    pub mtime: DateTime<Utc>,
    pub state: LibraryItemState,
    #[serde(default)]
    pub behavior_hints: MetaItemBehaviorHints,
}

impl LibraryItem {
    pub fn is_live(&self) -> bool {
        self.behavior_hints.is_live(&self.r#type)
    }
    #[inline]
    pub fn should_sync<E: Env + 'static>(&self) -> bool {
        let year_ago = E::now() - Duration::days(365);
        let recently_removed = self.removed && self.mtime > year_ago;
        self.r#type != "other" && (!self.removed || recently_removed)
    }
    #[inline]
    pub fn is_in_continue_watching(&self) -> bool {
        // re-added (!self.removed || temp) check
        // makes sure to add only relevant Library Items to the Continue Watching
        self.r#type != "other" && (!self.removed || self.temp) && self.state.time_offset > 0
    }

    /// Returns watch progress percentage
    #[inline]
    pub fn progress(&self) -> f64 {
        if self.state.time_offset > 0 && self.state.duration > 0 {
            (self.state.time_offset as f64 / self.state.duration as f64) * 100.0
        } else {
            0.0
        }
    }

    /// Returns whether the item has been watched
    #[inline]
    pub fn watched(&self) -> bool {
        self.state.times_watched > 0
    }

    /// Pulling notifications relies on a few key things:
    ///
    /// - LibraryItem should not be "other" or "movie", i.e. if you have "series" it will pull notifications
    /// - `LibraryItem.behavior_hints.default_video_id` should be `None`
    /// - The LibraryItem should not have been removed from the Library
    /// - The LibraryItem should not be temporary but in your LibraryItem
    pub fn should_pull_notifications(&self) -> bool {
        !self.state.no_notif
            && !self.is_live()
            && self.r#type != "other"
            && self.r#type != "movie"
            && self.behavior_hints.default_video_id.is_none()
            && !self.removed
            && !self.temp
    }

    #[inline]
    pub fn eq_no_mtime(&self, other: &LibraryItem) -> bool {
        self.id == other.id
            && self.removed == other.removed
            && self.temp == other.temp
            && self.ctime == other.ctime
            && self.state == other.state
            && self.name == other.name
            && self.r#type == other.r#type
            && self.poster == other.poster
            && self.poster_shape == other.poster_shape
            && self.behavior_hints == other.behavior_hints
    }

    pub fn mark_as_watched<E: Env>(&mut self, is_watched: bool) {
        if is_watched {
            self.state.times_watched = self.state.times_watched.saturating_add(1);
            self.state.last_watched = Some(E::now());
            // An explicit "mark as watched" action means there is no unfinished
            // playback to continue at this moment. A later play/rewatch will
            // establish fresh progress normally.
            self.state.time_offset = 0;
        } else {
            self.state.times_watched = 0;
        }
    }

    /// Sets the video as watched/not watched.
    pub fn mark_video_as_watched<E: Env>(
        &mut self,
        watched: &WatchedBitField,
        video: &Video,
        is_watched: bool,
    ) {
        let mut watched = watched.to_owned();
        watched.set_video(&video.id, is_watched);

        self.state.set_watched(watched);

        if is_watched {
            self.state.last_watched = match (&self.state.last_watched, &video.released) {
                (Some(last_watched), Some(released)) if last_watched < released => {
                    Some(released.to_owned())
                }
                (None, released) => released.to_owned(),
                (last_watched, _) => last_watched.to_owned(),
            };
        }
    }

    /// Advances the continue watching pointer to the given video and resets the playback state.
    pub fn advance_to_video(&mut self, video_id: &str) {
        self.state.video_id = Some(video_id.to_owned());
        self.state.overall_time_watched = self
            .state
            .overall_time_watched
            .saturating_add(self.state.time_watched);
        self.state.time_watched = 0;
        self.state.flagged_watched = 0;
        self.state.time_offset = 1;
    }

    /// Normalises series resume state after a watched-state mutation.
    ///
    /// If the current pointer belongs to the marked season and is now watched, advance through
    /// released watched episodes to the first released unwatched episode. If there is nothing
    /// currently left to continue, clear stale resume progress. Unreleased episodes and season 0
    /// boundaries follow MetaItem's existing next_video semantics.
    pub fn reconcile_series_resume_after_watched_change(
        &mut self,
        season: u32,
        watched: &WatchedBitField,
        meta_item: &MetaItem,
        now: &DateTime<Utc>,
    ) {
        let Some(current_id) = self.state.video_id.as_ref() else {
            return;
        };
        if !watched.get_video(current_id) {
            return;
        }
        let Some(mut position) = meta_item.videos.iter().position(|video| {
            &video.id == current_id
                && video
                    .series_info
                    .as_ref()
                    .is_some_and(|info| info.season == season)
        }) else {
            return;
        };
        if meta_item.is_live() {
            self.state.time_offset = 0;
            return;
        }

        loop {
            match meta_item.next_video_at(position, now) {
                Some(next) if watched.get_video(&next.id) => position += 1,
                Some(next) => {
                    self.advance_to_video(&next.id);
                    return;
                }
                None => {
                    self.state.time_offset = 0;
                    return;
                }
            }
        }
    }

    pub fn mark_videos_as_watched<E: Env>(
        &mut self,
        watched: &WatchedBitField,
        videos: Vec<&Video>,
        is_watched: bool,
    ) -> WatchedBitField {
        let mut watched = watched.to_owned();

        for video in &videos {
            watched.set_video(&video.id, is_watched);
        }

        self.state.set_watched(watched.clone());

        if is_watched {
            self.state.last_watched = match (
                &self.state.last_watched,
                videos.last().and_then(|last_video| last_video.released),
            ) {
                (Some(last_watched), Some(released)) if last_watched < &released => {
                    Some(released.to_owned())
                }
                (None, released) => released.to_owned(),
                (last_watched, _) => last_watched.to_owned(),
            };
        }

        watched
    }
}

impl<E: Env + 'static> From<(&MetaItemPreview, PhantomData<E>)> for LibraryItem {
    fn from((meta_item, _): (&MetaItemPreview, PhantomData<E>)) -> Self {
        LibraryItem {
            id: meta_item.id.to_owned(),
            removed: true,
            temp: true,
            ctime: Some(E::now()),
            mtime: E::now(),
            state: LibraryItemState {
                last_watched: Some(E::now()),
                ..LibraryItemState::default()
            },
            name: meta_item.name.to_owned(),
            r#type: meta_item.r#type.to_owned(),
            poster: meta_item.poster.to_owned(),
            poster_shape: meta_item.poster_shape.to_owned(),
            behavior_hints: MetaItemBehaviorHints {
                is_live: meta_item.behavior_hints.is_live(&meta_item.r#type),
                ..meta_item.behavior_hints.to_owned()
            },
        }
    }
}

impl From<(&MetaItemPreview, &LibraryItem)> for LibraryItem {
    fn from((meta_item, library_item): (&MetaItemPreview, &LibraryItem)) -> Self {
        LibraryItem {
            id: meta_item.id.to_owned(),
            name: meta_item.name.to_owned(),
            r#type: meta_item.r#type.to_owned(),
            poster: meta_item.poster.to_owned(),
            poster_shape: meta_item.poster_shape.to_owned(),
            behavior_hints: MetaItemBehaviorHints {
                is_live: meta_item.behavior_hints.is_live(&meta_item.r#type),
                ..meta_item.behavior_hints.to_owned()
            },
            removed: library_item.removed,
            temp: library_item.temp,
            ctime: library_item.ctime.to_owned(),
            mtime: library_item.mtime.to_owned(),
            state: library_item.state.to_owned(),
        }
    }
}

/// Only the marks whose video has no name yet. The last one stays with them, because the places are counted from it.
fn nameless(watched: &WatchedBitField) -> Option<WatchedBitField> {
    let marks = watched
        .videos()
        .enumerate()
        .filter(|(_, (_, is_watched))| *is_watched)
        .map(|(place, (id, _))| (place, id.is_empty()))
        .collect::<Vec<_>>();
    marks.iter().any(|(_, is_nameless)| *is_nameless).then(|| {
        let mut nameless = watched.to_owned();
        let before_last = &marks[..marks.len() - 1];
        for (place, _) in before_last.iter().filter(|(_, is_nameless)| !is_nameless) {
            nameless.set(*place, false);
        }
        nameless
    })
}

#[serde_as]
#[derive(Default, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryItemState {
    /// Indicates the last time this [`LibraryItem`] was watched and:
    /// - When we're playing the LibraryItem we're constantly updating the field
    /// - Marking the whole [`LibraryItem`] as watched will update the field
    /// to the latest released video if `last_watched < released date`.
    /// - Marking a video from the [`LibraryItem`] will update the field
    /// to the video released date if `last_watched < released date`.
    #[serde(default)]
    #[serde_as(deserialize_as = "DefaultOnNull<NoneAsEmptyString>")]
    pub last_watched: Option<DateTime<Utc>>,
    /// In milliseconds
    pub time_watched: u64,
    /// In milliseconds
    pub time_offset: u64,
    /// In milliseconds
    pub overall_time_watched: u64,
    /// Shows how many times this item has been watched.
    ///
    /// Incremented once for each video watched (series)
    /// or in the case of no videos (e.g. movies) - every time
    pub times_watched: u32,
    // @TODO: consider bool that can be deserialized from an integer
    /// Flag indicating that a movie has been watched
    pub flagged_watched: u32,
    /// In milliseconds
    pub duration: u64,
    /// The last video watched.
    ///
    /// - For meta's without videos it's either `behavior_hints.default_video_id` (if present) or the `meta.id`
    /// - For meta's with video - the played video.
    #[serde(default, rename = "video_id")]
    #[serde_as(deserialize_as = "DefaultOnNull<NoneAsEmptyString>")]
    pub video_id: Option<String>,
    /// Field tracking watched videos.
    /// For [`LibraryItem`]s without videos, this field should [`None`].
    #[serde(default)]
    #[serde_as(deserialize_as = "DefaultOnNull<NoneAsEmptyString>")]
    pub watched: Option<WatchedField>,
    /// The watched videos by their ids. Where they are known, [`LibraryItemState::watched`] is only for apps that don't
    /// know this field: its places are those of the list that was there when it was written.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[serde_as(deserialize_as = "DefaultOnError")]
    pub watched_videos: Option<WatchedVideos>,
    /// The marks of the same title from another library that joined this one, or from another list of its videos.
    ///
    /// Only the list of the videos tells which of them they stand for, so they
    /// are joined with [`LibraryItemState::watched`] when it is known, and
    /// become a part of it as soon as it is written.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub other_marks: Vec<WatchedField>,
    /// Weather or not to receive notification for the given [`LibraryItem`].
    ///
    /// Default: receive notifications
    #[serde(default)]
    pub no_notif: bool,
}

impl LibraryItemState {
    /// The marks have to come from [`LibraryItemState::watched_bitfield`], which has the other ones in it.
    ///
    /// Those that stand for none of its videos wait for another list: some addons count the episodes in their own way.
    /// The first marks can be the ones that wait.
    pub fn set_watched(&mut self, watched: WatchedBitField) {
        let mut videos = self.watched_videos.take().unwrap_or_else(|| {
            self.other_marks.extend(self.watched.take());
            WatchedVideos::default()
        });
        self.other_marks
            .retain(|marks| marks.has_any() && !watched.has_anchor_of(marks));
        for (id, is_watched) in watched.videos().filter(|(id, _)| !id.is_empty()) {
            videos.set(id, is_watched);
        }
        self.watched_videos = Some(videos);
        let nameless = nameless(&watched);
        // A list that has their names comes later.
        self.other_marks.extend(nameless.map(WatchedField::from));
        self.watched = Some(WatchedField::from(watched));
    }

    /// Marks one video, also when nobody knows the list of the videos, or it isn't in there.
    pub fn set_watched_video(&mut self, id: &str) {
        if self.watched_videos.is_none() {
            self.other_marks.extend(self.watched.to_owned());
        }
        self.watched_videos
            .get_or_insert_with(WatchedVideos::default)
            .set(id, true);
    }

    /// An account doesn't keep the ids of the videos. So they stay as long as it gives back the marks that it was given.
    pub fn keep_videos_of(&mut self, own: &LibraryItemState) {
        if self.watched_videos.is_none() && self.watched == own.watched {
            self.watched_videos = own.watched_videos.to_owned();
            self.other_marks = own.other_marks.to_owned();
        }
    }

    pub fn watched_bitfield(&self, videos: &[Video]) -> WatchedBitField {
        let video_ids = || {
            videos
                .iter()
                .sorted_by(|a, b| {
                    a.series_info
                        .as_ref()
                        .map(|info| info.season as i64)
                        .unwrap_or(i64::MIN)
                        .cmp(
                            &b.series_info
                                .as_ref()
                                .map(|info| info.season as i64)
                                .unwrap_or(i64::MIN),
                        )
                        .then(
                            a.series_info
                                .as_ref()
                                .map(|info| info.episode as i64)
                                .unwrap_or(i64::MIN)
                                .cmp(
                                    &b.series_info
                                        .as_ref()
                                        .map(|info| info.episode as i64)
                                        .unwrap_or(i64::MIN),
                                ),
                        )
                        .then(
                            a.released
                                .as_ref()
                                .map(|released| released.timestamp_millis())
                                .unwrap_or(i64::MIN)
                                .cmp(
                                    &b.released
                                        .as_ref()
                                        .map(|released| released.timestamp_millis())
                                        .unwrap_or(i64::MIN),
                                ),
                        )
                })
                .map(|video| &video.id)
                .cloned()
                .collect::<Vec<_>>()
        };
        let by_id = self.watched_videos.as_ref().map(|videos| {
            let ids = video_ids();
            let watched = ids.iter().map(|id| videos.contains(id)).collect();
            WatchedBitField::construct_from_array(watched, ids)
        });
        let by_place = self.watched.iter().filter(|_| by_id.is_none());
        let by_place = by_place
            .chain(&self.other_marks)
            // TODO: Construct WatchedBitField from `BitField8`
            .filter_map(|watched_field| {
                WatchedBitField::construct_with_videos(watched_field.clone(), video_ids()).ok()
            })
            .collect::<Vec<_>>();
        by_id
            .into_iter()
            .chain(by_place)
            .reduce(WatchedBitField::join)
            .unwrap_or_else(|| WatchedBitField::construct_from_array(vec![], video_ids()))
    }
}
