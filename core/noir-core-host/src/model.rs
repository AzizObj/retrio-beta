use futures::executor::block_on;
use serde::Serialize;
use stremio_core::{
    constants::{
        CONTENT_SETTINGS_STORAGE_KEY, DISMISSED_EVENTS_STORAGE_KEY, LIBRARY_RECENT_STORAGE_KEY,
        LIBRARY_STORAGE_KEY, NOTIFICATIONS_STORAGE_KEY, PROFILE_STORAGE_KEY,
        SEARCH_HISTORY_STORAGE_KEY, STREAMING_SERVER_URLS_STORAGE_KEY, STREAMS_STORAGE_KEY,
        STREAM_PRESETS_STORAGE_KEY,
    },
    models::{
        addon_details::AddonDetails,
        catalog_with_filters::CatalogWithFilters,
        catalogs_with_extra::CatalogsWithExtra,
        continue_watching_preview::ContinueWatchingPreview,
        ctx::Ctx,
        installed_addons_with_filters::InstalledAddonsWithFilters,
        library_with_filters::{LibraryWithFilters, NotRemovedFilter},
        local_search::LocalSearch,
        meta_details::MetaDetails,
        player::Player,
        streaming_server::StreamingServer,
    },
    runtime::{Effects, Env, EnvError},
    types::{
        addon::Descriptor, content_settings::ContentSettingsBucket, events::DismissedEventsBucket,
        library::LibraryBucket, notifications::NotificationsBucket, profile::Profile,
        resource::MetaItemPreview, search_history::SearchHistoryBucket,
        server_urls::ServerUrlsBucket, stream_presets::StreamPresetsBucket, streams::StreamsBucket,
    },
    Model,
};

use crate::{env::NativeEnv, storage::Storage};

#[derive(Model, Clone)]
#[model(NativeEnv)]
pub(crate) struct NativeModel {
    ctx: Ctx,
    continue_watching_preview: ContinueWatchingPreview,
    board: CatalogsWithExtra,
    discover: CatalogWithFilters<MetaItemPreview>,
    library: LibraryWithFilters<NotRemovedFilter>,
    search: CatalogsWithExtra,
    local_search: LocalSearch,
    meta_details: MetaDetails,
    remote_addons: CatalogWithFilters<Descriptor>,
    installed_addons: InstalledAddonsWithFilters,
    addon_details: AddonDetails,
    streaming_server: StreamingServer,
    player: Player,
}

impl NativeModel {
    pub(crate) fn load(storage: &Storage) -> Result<(Self, Effects), EnvError> {
        block_on(NativeEnv::migrate_storage_schema())?;

        let profile: Profile = storage.get(PROFILE_STORAGE_KEY)?.unwrap_or_default();
        let uid = profile.uid();
        let (library, library_saves) = LibraryBucket::from_storage(
            uid.clone(),
            storage.get(LIBRARY_RECENT_STORAGE_KEY)?,
            storage.get(LIBRARY_STORAGE_KEY)?,
        );
        let streams = storage
            .get(STREAMS_STORAGE_KEY)?
            .unwrap_or_else(|| StreamsBucket::new(uid.clone()));
        let content_settings = storage
            .get::<ContentSettingsBucket>(CONTENT_SETTINGS_STORAGE_KEY)?
            .filter(|bucket| bucket.uid == uid)
            .unwrap_or_else(|| ContentSettingsBucket::new(uid.clone()));
        let stream_presets = storage
            .get(STREAM_PRESETS_STORAGE_KEY)?
            .unwrap_or_else(|| StreamPresetsBucket::new(uid.clone()));
        let server_urls = storage
            .get(STREAMING_SERVER_URLS_STORAGE_KEY)?
            .unwrap_or_else(|| ServerUrlsBucket::new::<NativeEnv>(uid.clone()));
        let notifications = storage
            .get(NOTIFICATIONS_STORAGE_KEY)?
            .unwrap_or_else(|| NotificationsBucket::new::<NativeEnv>(uid.clone(), vec![]));
        let search_history = storage
            .get(SEARCH_HISTORY_STORAGE_KEY)?
            .unwrap_or_else(|| SearchHistoryBucket::new(uid.clone()));
        let dismissed_events = storage
            .get(DISMISSED_EVENTS_STORAGE_KEY)?
            .unwrap_or_else(|| DismissedEventsBucket::new(uid));

        let (continue_watching_preview, preview_effects) =
            ContinueWatchingPreview::new(&library, &notifications);
        let (discover, discover_effects) = CatalogWithFilters::new(&profile);
        let (library_model, library_effects) = LibraryWithFilters::new(&library, &notifications);
        let (remote_addons, remote_effects) = CatalogWithFilters::new(&profile);
        let (installed_addons, installed_effects) = InstalledAddonsWithFilters::new(&profile);
        let (streaming_server, server_effects) = StreamingServer::new::<NativeEnv>(&profile);
        let (local_search, search_effects) = LocalSearch::new::<NativeEnv>();

        let mut ctx = Ctx::new(
            profile,
            library,
            streams,
            content_settings,
            stream_presets,
            server_urls,
            notifications,
            search_history,
            dismissed_events,
        );
        ctx.library_saves = library_saves;
        storage.finish_migration()?;
        Ok((
            Self {
                ctx,
                continue_watching_preview,
                board: Default::default(),
                discover,
                library: library_model,
                search: Default::default(),
                local_search,
                meta_details: Default::default(),
                remote_addons,
                installed_addons,
                addon_details: Default::default(),
                streaming_server,
                player: Default::default(),
            },
            preview_effects
                .join(discover_effects)
                .join(library_effects)
                .join(remote_effects)
                .join(installed_effects)
                .join(server_effects)
                .join(search_effects),
        ))
    }

    pub(crate) fn state(&self, field: NativeModelField) -> serde_json::Result<String> {
        fn json(value: &impl Serialize) -> serde_json::Result<String> {
            serde_json::to_string(value)
        }

        match field {
            NativeModelField::Ctx => json(&self.ctx),
            NativeModelField::ContinueWatchingPreview => json(&self.continue_watching_preview),
            NativeModelField::Board => json(&self.board),
            NativeModelField::Discover => json(&self.discover),
            NativeModelField::Library => json(&self.library),
            NativeModelField::Search => json(&self.search),
            NativeModelField::LocalSearch => json(&self.local_search),
            NativeModelField::MetaDetails => json(&self.meta_details),
            NativeModelField::RemoteAddons => json(&self.remote_addons),
            NativeModelField::InstalledAddons => json(&self.installed_addons),
            NativeModelField::AddonDetails => json(&self.addon_details),
            NativeModelField::StreamingServer => json(&self.streaming_server),
            NativeModelField::Player => json(&self.player),
        }
    }
}
