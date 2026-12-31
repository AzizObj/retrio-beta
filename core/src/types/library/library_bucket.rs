use crate::constants::LIBRARY_RECENT_COUNT;
use crate::types::library::{LibraryItem, LibraryItemId};
use crate::types::profile::UID;
use enclose::enclose;
use futures::{
    channel::oneshot,
    future::{self, BoxFuture, Shared},
    FutureExt,
};
use serde::{Deserialize, Serialize, Serializer};
use std::collections::{HashMap, HashSet};

#[derive(Default, Clone, PartialEq, Eq, Serialize, Deserialize, Debug)]
pub struct LibraryBucket {
    /// User ID
    pub uid: UID,
    /// [`HashMap`] Key is the [`LibraryItem`]`.id`.
    pub items: HashMap<String, LibraryItem>,
}

impl LibraryBucket {
    pub fn new(uid: UID, items: Vec<LibraryItem>) -> Self {
        LibraryBucket {
            uid,
            items: items
                .into_iter()
                .map(|item| (item.id.to_owned(), item))
                .collect(),
        }
    }
    /// The library as its two parts are in the storage, and the saves that go on from there.
    pub fn from_storage(
        uid: UID,
        recent: Option<LibraryBucket>,
        other: Option<LibraryBucket>,
    ) -> (Self, LibrarySaves) {
        let mut library = LibraryBucket::new(uid, vec![]);
        if let Some(other) = other {
            library.merge_bucket(other);
        }
        let mut recent_ids = HashSet::new();
        if let Some(recent) = recent.filter(|bucket| bucket.uid == library.uid) {
            // A title can be in both. When they have the same time, the smaller part was written later.
            recent_ids.extend(
                recent
                    .items
                    .values()
                    .filter(|item| match library.items.get(&item.id) {
                        Some(other) => item.mtime >= other.mtime,
                        None => true,
                    })
                    .map(|item| item.id.to_owned()),
            );
            library.merge_bucket(recent);
        }
        let in_storage = InStorage {
            recent: recent_ids,
            is_whole: true,
        };
        (library, LibrarySaves::new(in_storage))
    }
    pub fn merge_bucket(&mut self, bucket: LibraryBucket) {
        if self.uid == bucket.uid {
            self.merge_items(bucket.items.into_values().collect());
        };
    }
    pub fn merge_items(&mut self, items: Vec<LibraryItem>) {
        for new_item in items.into_iter() {
            match self.items.get_mut(&new_item.id) {
                Some(item) => {
                    if new_item.mtime >= item.mtime {
                        *item = new_item;
                    }
                }
                None => {
                    self.items.insert(new_item.id.to_owned(), new_item);
                }
            }
        }
    }
    pub(crate) fn recent_items(&self) -> Vec<&LibraryItem> {
        let mut items = self.items.values().collect::<Vec<_>>();
        if items.len() > LIBRARY_RECENT_COUNT {
            items.select_nth_unstable_by(LIBRARY_RECENT_COUNT, |a, b| b.mtime.cmp(&a.mtime));
            items.truncate(LIBRARY_RECENT_COUNT);
        }
        items
    }
}

/// What the storage has of the library.
#[derive(Default, Clone, Debug)]
pub(crate) struct InStorage {
    /// The titles whose last saved version is in the smaller part. The bigger part has that of all the others.
    pub recent: HashSet<LibraryItemId>,
    /// Whether there was room for everything until now.
    pub is_whole: bool,
}

/// The saves of the library. Each one waits for the one before it, and hears from it what the storage has.
#[derive(Clone, Debug)]
pub struct LibrarySaves(Shared<BoxFuture<'static, InStorage>>);

impl LibrarySaves {
    fn new(in_storage: InStorage) -> Self {
        LibrarySaves(future::ready(in_storage).boxed().shared())
    }
    /// What the storage has by the turn of this save, and where to tell the next one what it has after it.
    pub(crate) fn next(
        &mut self,
    ) -> (
        Shared<BoxFuture<'static, InStorage>>,
        oneshot::Sender<InStorage>,
    ) {
        let (sender, receiver) = oneshot::channel();
        let before = self.0.to_owned();
        self.0 = enclose!((before) async move {
            match receiver.await {
                Ok(in_storage) => in_storage,
                // Nobody knows what a save left behind that never came to its end, so the next one writes everything. The
                // one before it can still be writing.
                Err(_) => {
                    before.await;
                    InStorage::default()
                }
            }
        })
        .boxed()
        .shared();
        (before, sender)
    }
    /// The library is another one from now on, and what the storage has is not a part of it.
    pub(crate) fn start_over(&mut self) {
        self.0 = self
            .0
            .to_owned()
            .map(|_| InStorage::default())
            .boxed()
            .shared();
    }
}

impl Default for LibrarySaves {
    fn default() -> Self {
        LibrarySaves::new(InStorage::default())
    }
}

#[derive(Serialize)]
pub struct LibraryBucketRef<'a> {
    pub uid: &'a UID,
    pub items: HashMap<&'a str, &'a LibraryItem>,
}

impl<'a> LibraryBucketRef<'a> {
    pub fn new(uid: &'a UID, items: &[&'a LibraryItem]) -> Self {
        LibraryBucketRef {
            uid,
            items: items.iter().map(|item| (item.id.as_str(), *item)).collect(),
        }
    }
}

#[derive(Serialize)]
pub(crate) struct LibraryBucketSliceRef<'a> {
    pub uid: &'a UID,
    #[serde(serialize_with = "serialize_items_by_id")]
    pub items: &'a [&'a LibraryItem],
}

fn serialize_items_by_id<S: Serializer>(
    items: &&[&LibraryItem],
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.collect_map(items.iter().map(|item| (item.id.as_str(), *item)))
}
