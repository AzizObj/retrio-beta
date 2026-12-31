// Copyright (C) 2017-2026 Smart code 203358507

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useDiscord, usePlatform, useShortcuts } from 'stremio/common';
import { getOptionKeys } from 'stremio/common/CustomInterface';
import { identity, useCustomThemes } from 'stremio/common/CustomThemes';
import { useEngine, useOffersNames } from 'stremio/common/Films';
import { PERSON } from 'stremio/common/People';
import { useSourceChoice } from 'stremio/common/SourceChoice';
import { canConfigurePlayerLandscapeLock } from 'stremio/common/playerLandscapeOrientation';
import { useProfiles } from 'stremio/common/useProfiles';
import { PAGES } from './constants';
import { isCacheLocationSupported } from './Streaming/useCacheLocation';
import type { SettingsGroup } from './useSettingsPages';

type Candidate = {
    terms: string[],
    label: string,
    page: string,
    row?: string,
};

type SearchResult = {
    id: string,
    label: string,
    crumb: string,
    page: string,
    row?: string,
};

const PAGE_KEYS: Record<string, string> = {
    [PAGES.DEVICE]: 'device browser this device this browser hardware',
    [PAGES.STREAMING]: 'device browser this device this browser server',
};

const SHORTCUT_KEYS: Record<string, string> = {
    fullscreen: 'full screen',
    exit: 'full screen',
};

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

const toWords = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}%]+/u).filter(Boolean);

const useSettingsSearch = (query: string, groups: SettingsGroup[], profile: Profile, streamingServer: StreamingServer, spotlightPicks: number, offersTrakt: boolean) => {
    const { t } = useTranslation();
    const platform = usePlatform();
    const discord = useDiscord();
    const { theme } = useCustomThemes();
    const { order: sourceOrder } = useSourceChoice();
    const knowsFilms = useEngine() !== null;
    const offersNames = useOffersNames();
    const { grouped: shortcutGroups } = useShortcuts();
    const { userProfiles, currentProfile, atLimit } = useProfiles();

    const candidates = useMemo(() => {
        const { shell } = platform;
        const auth = profile.auth;
        const serverSettings = streamingServer.settings?.type === 'Ready' ? streamingServer.settings.content as StreamingServerSettings : null;
        const serverReady = serverSettings !== null;
        const spotlightRowsLabel = spotlightPicks > 1 ? t('SETTINGS_SPOTLIGHT_SHOW_ROWS') : t('SETTINGS_SPOTLIGHT_SHOW_ROW');
        const row = (page: string, rowId: string, label: string, keys = '', button = ''): Candidate => ({ terms: [`${label} ${keys} ${button}`], label, page, row: rowId });
        const canManageAddons = currentProfile?.canManageAddons === true;
        const accountAdmin = currentProfile?.isMaster !== false;
        const showsLock = (userProfile: UserProfile) => (userProfiles?.length ?? 0) > 1 || userProfile.hasPin;
        const lockProfile = userProfiles?.find((userProfile: UserProfile) => userProfile.isMaster && showsLock(userProfile)) ?? userProfiles?.find(showsLock);

        const byPage: Record<string, Candidate[]> = {
            [PAGES.INTERFACE]: [
                row(PAGES.INTERFACE, 'lang', t('SETTINGS_UI_LANGUAGE'), 'language translation locale'),
                ...(offersNames ? [row(PAGES.INTERFACE, 'names', t('FILMS_OWN_NAMES'), 'arabic names titles')] : []),
                row(PAGES.INTERFACE, 'theme', t('THEME'), 'color dark retrio najd alula red sea'),
                ...(theme === identity ? [row(PAGES.INTERFACE, 'oled', t('THEME_OLED'), 'true black amoled pure')] : []),
                row(PAGES.INTERFACE, 'zoom', t('SETTINGS_UI_ZOOM'), 'scale size bigger smaller'),
                row(PAGES.INTERFACE, 'spotlight', t('SETTINGS_SHOW_SPOTLIGHT'), 'hero banner'),
                row(PAGES.INTERFACE, 'spotlightCatalogs', t('SETTINGS_SPOTLIGHT_CATALOGS_TITLE'), 'hero'),
                row(PAGES.INTERFACE, 'spotlightRows', spotlightRowsLabel),
                row(PAGES.INTERFACE, 'blur', t('SETTINGS_BLUR_UNWATCHED_IMAGE'), 'spoilers hide image'),
                row(PAGES.INTERFACE, 'gamepad', t('SETTINGS_GAMEPAD'), 'controller support'),
                row(PAGES.INTERFACE, 'layout', t('UI_LAYOUT'), 'layout navbar menu cinema dock'),
                ...getOptionKeys(theme.scene !== 'plain').map((option) => row(PAGES.INTERFACE, `ui-${option}`, t(`UI_${option.toUpperCase()}`), 'customize interface')),
            ],
            [PAGES.CONTENT]: [
                ...(profile.features.catalogWeights && canManageAddons ? [row(PAGES.CONTENT, 'organize', t('ORGANIZE_CONTENT'), 'catalogs hide reorder rename')] : []),
                ...(profile.features.streamPresets ? [row(PAGES.CONTENT, 'streamPresets', t('SETTINGS_FILTER_STREAMS'), 'presets tags')] : []),
            ],
            [PAGES.PLAYER]: [
                row(PAGES.PLAYER, 'subLang', t('SETTINGS_SUBTITLES_LANGUAGE'), 'captions default subtitles'),
                row(PAGES.PLAYER, 'secondarySubLang', t('SETTINGS_SECONDARY_SUBTITLES_LANGUAGE'), 'captions second subtitles language secondary'),
                row(PAGES.PLAYER, 'subFont', t('SETTINGS_SUBTITLES_FONT'), 'captions typeface ttf otf import'),
                row(PAGES.PLAYER, 'subSize', t('SETTINGS_SUBTITLES_SIZE'), 'captions font subtitles'),
                row(PAGES.PLAYER, 'subPos', t('PLAYER_SUBTITLES_VERTICAL_POSITION'), 'captions offset'),
                row(PAGES.PLAYER, 'subColor', t('SETTINGS_SUBTITLES_COLOR'), 'captions subtitles text'),
                row(PAGES.PLAYER, 'subBg', t('SETTINGS_SUBTITLES_COLOR_BACKGROUND'), 'captions subtitles background'),
                row(PAGES.PLAYER, 'subOutline', t('SETTINGS_SUBTITLES_COLOR_OUTLINE'), 'captions subtitles outline'),
                row(PAGES.PLAYER, 'subBold', t('BOLD'), 'captions subtitles font weight'),
                row(PAGES.PLAYER, 'ass', t('SETTINGS_ASS_SUBTITLES_STYLING'), 'captions subtitles anime ass'),
                ...(shell.capabilities.subtitleSync ? [row(PAGES.PLAYER, 'autoSync', t('PLAYER_EXTRA_SYNC'), 'captions timing delay data')] : []),
                row(PAGES.PLAYER, 'audio', t('SETTINGS_DEFAULT_AUDIO_TRACK'), 'language dub default audio track'),
                row(PAGES.PLAYER, 'secondaryAudio', t('SETTINGS_SECONDARY_AUDIO_TRACK'), 'language dub second secondary audio track'),
                row(PAGES.PLAYER, 'seek', t('SETTINGS_SEEK_KEY'), 'skip seek time'),
                row(PAGES.PLAYER, 'seekShift', t('SETTINGS_SEEK_KEY_SHIFT'), 'skip seek time'),
                row(PAGES.PLAYER, 'clock', t('SETTINGS_PLAYER_SHOW_CLOCK'), 'time hour player'),
                row(PAGES.PLAYER, 'loadingStats', t('SETTINGS_PLAYER_SHOW_LOADING_STATISTICS'), 'peers speed torrent buffering statistics'),
                ...(shell.capabilities.seekPreview ? [row(PAGES.PLAYER, 'seekPictures', t('PLAYER_EXTRA_PICTURES'), 'thumbnails preview data')] : []),
                row(PAGES.PLAYER, 'bar', t('UI_PLAYER_BAR'), 'buttons icons controls remove hide add'),
                row(PAGES.PLAYER, 'sourceOrder', t('SOURCE_ORDER'), 'play button source cached quality addon', t('SOURCE_CHOICE')),
                ...(sourceOrder !== 'addons' ? [
                    row(PAGES.PLAYER, 'sourceQuality', t('SOURCE_QUALITY_LIMIT'), 'play button source resolution 4k 1080p 720p', t('SOURCE_CHOICE')),
                    row(PAGES.PLAYER, 'sourceSize', t('SOURCE_SIZE_LIMIT'), 'play button source gigabytes data', t('SOURCE_CHOICE')),
                ] : []),
                row(PAGES.PLAYER, 'auto', t('AUTO_PLAY'), 'binge'),
                row(PAGES.PLAYER, 'popup', t('SETTINGS_NEXT_VIDEO_POPUP_DURATION'), 'binge next video episode popup duration'),
                ...(shell.capabilities.introFinder ? [row(PAGES.PLAYER, 'autoSkip', t('PLAYER_EXTRA_SKIP'), 'opening recap intro skip automatic')] : []),
                ...(canConfigurePlayerLandscapeLock(platform, profile.settings) ? [
                    row(PAGES.PLAYER, 'landscape', t('SETTINGS_PLAYER_LANDSCAPE_LOCK'), 'orientation rotation fullscreen'),
                ] : []),
                row(PAGES.PLAYER, 'external', t('SETTINGS_PLAY_IN_EXTERNAL_PLAYER'), 'vlc mpv iina external player'),
            ],
            [PAGES.INTEGRATIONS]: [
                ...(offersTrakt ? [row(PAGES.INTEGRATIONS, 'trakt', t('SETTINGS_TRAKT'), 'scrobble sync connect disconnect')] : []),
                ...(knowsFilms ? [row(PAGES.INTEGRATIONS, 'films', t('FILMS'), 'tmdb films series arabic description poster key')] : []),
                row(PAGES.INTEGRATIONS, 'ratings', t('RATINGS'), 'mdblist letterboxd rotten tomatoes ratings scores imdb'),
                ...(auth !== null ? [row(PAGES.INTEGRATIONS, 'calendar', t('SETTINGS_SUBSCRIBE_CALENDAR'), 'ics ical episodes', t('SETTINGS_CALENDAR_SUBSCRIBE'))] : []),
            ],
            [PAGES.DEVICE]: [
                row(PAGES.DEVICE, 'surround', t('SETTINGS_SURROUND_SOUND'), 'audio 5.1'),
                ...(shell.active && shell.capabilities.audioPassthrough ? [row(PAGES.DEVICE, 'passthrough', t('SETTINGS_AUDIO_PASSTHROUGH'), 'audio spdif dolby dts truehd receiver passthrough')] : []),
                ...(shell.active ? [row(PAGES.DEVICE, 'hwdec', t('SETTINGS_HWDEC'), 'gpu hwdec hardware accelerated decoding')] : []),
                ...(shell.active && shell.capabilities.gpuVideoProcessing ? [row(PAGES.DEVICE, 'gpu', t('SETTINGS_GPU_VIDEO_PROCESSING'), 'rtx vsr hdr nvidia gpu processing')] : []),
                ...(shell.active && platform.name === 'windows' ? [row(PAGES.DEVICE, 'videoMode', t('SETTINGS_VIDEO_MODE'), 'renderer')] : []),
                ...(shell.active ? [row(PAGES.DEVICE, 'pause', t('SETTINGS_PAUSE_MINIMIZED'), 'background playback')] : []),
                ...(shell.capabilities.mpvConfig ? [row(PAGES.DEVICE, 'mpvConfig', t('SETTINGS_MPV_CONFIG'), 'mpv config')] : []),
                ...(shell.active ? [
                    row(PAGES.DEVICE, 'quit', t('SETTINGS_QUIT_ON_CLOSE'), 'tray window close'),
                    row(PAGES.DEVICE, 'esc', t('SETTINGS_FULLSCREEN_EXIT'), 'esc keyboard fullscreen'),
                ] : []),
                ...(shell.active && discord.available ? [row(PAGES.DEVICE, 'discord', t('SETTINGS_DISCORD'), 'rich presence rpc')] : []),
            ],
            [PAGES.STREAMING]: [
                { terms: [`${t('SETTINGS_GROUP_STREAMING_SERVER')} url address`], label: t('SETTINGS_GROUP_STREAMING_SERVER'), page: PAGES.STREAMING, row: 'urls' },
                ...(streamingServer.remoteUrl !== null ? [row(PAGES.STREAMING, 'remoteUrl', t('SETTINGS_REMOTE_URL'), 'https link', t('COPY'))] : []),
                ...(serverReady && serverSettings.remoteHttps ? [row(PAGES.STREAMING, 'https', t('SETTINGS_STREAMING_HTTPS_ENDPOINT'), 'ssl')] : []),
                ...(serverReady ? [row(PAGES.STREAMING, 'cache', t('SETTINGS_SERVER_CACHE_SIZE'), 'disk storage cache size')] : []),
                ...(isCacheLocationSupported(platform, streamingServer) ? [row(PAGES.STREAMING, 'drive', t('SETTINGS_CACHING_DRIVE'), 'disk storage folder caching cache')] : []),
                ...(serverReady ? [row(PAGES.STREAMING, 'torrent', t('SETTINGS_SERVER_TORRENT_PROFILE'), 'peers speed profile')] : []),
            ],
            [PAGES.PROFILES]: [
                ...(userProfiles ?? []).map((userProfile: UserProfile) => ({ terms: [userProfile.name], label: userProfile.name, page: `${PAGES.PROFILES}/${userProfile._id}` })),
                ...(!atLimit ? [{ terms: [`${t('USER_PROFILES_ADD_PROFILE')} new create`], label: t('USER_PROFILES_ADD_PROFILE'), page: `${PAGES.PROFILES}/add` }] : []),
                ...(lockProfile ? [{ terms: [`${t('SETTINGS_PROFILE_LOCK_TIMEOUT')} pin lock timeout security`], label: t('SETTINGS_PROFILE_LOCK_TIMEOUT'), page: `${PAGES.PROFILES}/${lockProfile._id}/more` }] : []),
            ],
            [PAGES.ACCOUNT]: [
                auth !== null ?
                    { terms: [t('LOG_OUT'), 'logout', 'sign out'], label: t('LOG_OUT'), page: PAGES.ACCOUNT }
                    :
                    { terms: [`${t('LOG_IN')} / ${t('SIGN_UP')}`, 'login', 'signup'], label: `${t('LOG_IN')} / ${t('SIGN_UP')}`, page: PAGES.ACCOUNT },
                row(PAGES.ACCOUNT, 'avatar', t('CUSTOM_AVATAR'), 'avatar photo image icon', t('CUSTOM_AVATAR_CHOOSE')),
                ...(auth?.user && accountAdmin ? [row(PAGES.ACCOUNT, 'plan', t('SETTINGS_ACCOUNT_SETTINGS'), 'plan sessions billing', t('PROFILE_OPEN'))] : []),
                ...(auth?.user?.email && accountAdmin ? [row(PAGES.ACCOUNT, 'password', t('PASSWORD'), 'reset login security', t('SETTINGS_CHANGE_PASSWORD'))] : []),
                ...(auth?.user ? [row(PAGES.ACCOUNT, 'export', t('SETTINGS_DATA_EXPORT'), 'download gdpr backup', t('SETTINGS_DATA_EXPORT_BUTTON'))] : []),
                ...(PERSON === null && shell.capabilities.syncFolder ? [row(PAGES.ACCOUNT, 'sync', t('SYNC'), 'cloud devices folder onedrive google drive dropbox', t('SYNC_CHOOSE'))] : []),
                row(PAGES.ACCOUNT, 'backup', t('BACKUP'), 'export import restore file', `${t('BACKUP_SAVE')} ${t('BACKUP_RESTORE')}`),
                ...(auth === null ? [row(PAGES.ACCOUNT, 'move', t('MOVE'), 'import transfer stremio nuvio library add-ons', t('MOVE_BUTTON'))] : []),
                ...(auth?.user && accountAdmin ? [row(PAGES.ACCOUNT, 'move', t('LEAVE_ACCOUNT'), 'guest local offline sign out move', t('LEAVE_ACCOUNT_BUTTON'))] : []),
                ...(auth?.user && accountAdmin ? [
                    { terms: [`${t('SETTINGS_ACCOUNT_DELETION')} ${t('SETTINGS_DELETE_ACCOUNT')} delete remove close request`], label: t('SETTINGS_DELETE_ACCOUNT'), page: PAGES.ACCOUNT, row: 'deletion' },
                ] : []),
            ],
            [PAGES.SHORTCUTS]: shortcutGroups.flatMap(({ label, shortcuts }) => [
                { terms: [`${t(label)} keyboard`], label: t(label), page: PAGES.SHORTCUTS },
                ...shortcuts.map((shortcut) => row(PAGES.SHORTCUTS, shortcut.name, t(shortcut.label), SHORTCUT_KEYS[shortcut.name])),
            ]),
            [PAGES.HELP]: [
                { terms: [t('SETTINGS_GROUP_HELP')], label: t('SETTINGS_GROUP_HELP'), page: PAGES.HELP },
                { terms: [`${t('SETTINGS_ABOUT_RETRIO')} version build`], label: t('SETTINGS_ABOUT_RETRIO'), page: PAGES.HELP, row: 'vApp' },
                row(PAGES.HELP, 'vApp', t('SETTINGS_APP_VERSION')),
                row(PAGES.HELP, 'vBuild', t('SETTINGS_BUILD_VERSION')),
                ...(serverSettings?.serverVersion ? [row(PAGES.HELP, 'vServer', t('SETTINGS_SERVER_VERSION'))] : []),
                ...(typeof shell.state.version === 'string' ? [row(PAGES.HELP, 'vShell', t('SETTINGS_SHELL_VERSION'))] : []),
                row(PAGES.HELP, 'copyDetails', t('SETTINGS_COPY_DETAILS')),
                { terms: [t('SETTINGS_GROUP_LEGAL')], label: t('SETTINGS_GROUP_LEGAL'), page: PAGES.HELP },
                { terms: [t('TERMS_OF_SERVICE')], label: t('TERMS_OF_SERVICE'), page: PAGES.HELP },
                { terms: [t('PRIVACY_POLICY')], label: t('PRIVACY_POLICY'), page: PAGES.HELP },
                { terms: [t('SETTINGS_SOURCE_CODE')], label: t('SETTINGS_SOURCE_CODE'), page: PAGES.HELP },
                ...(shell.active ? [{ terms: [`${t('LICENSES')} open source legal`], label: t('LICENSES'), page: PAGES.HELP }] : []),
            ],
        };

        return groups.flatMap((group) => group.pages.flatMap((page) => {
            const standalone = page.id === PAGES.HELP || page.id === PAGES.SHORTCUTS;
            const crumb = standalone || group.label === page.label ? page.label : `${group.label} › ${page.label}`;
            const pageCrumb = standalone ? t('SETTINGS_SEARCH_PAGE') : group.label;
            return [
                { terms: [page.label, PAGE_KEYS[page.id] ?? ''], label: page.label, page: page.id, crumb: pageCrumb },
                ...(byPage[page.id] ?? []).map((candidate) => ({ ...candidate, crumb })),
            ];
        }));
    }, [t, groups, platform, discord.available, profile, streamingServer, shortcutGroups, spotlightPicks, offersTrakt, theme, sourceOrder, knowsFilms, offersNames, userProfiles, currentProfile, atLimit]);

    return useMemo<SearchResult[]>(() => {
        const tokens = toWords(query);
        if (tokens.length === 0) return [];

        const matches = (text: string) => {
            const lower = text.toLowerCase();
            const words = toWords(text);
            return tokens.every((token) => CJK.test(token) ? lower.includes(token) : words.some((word) => word.startsWith(token)));
        };

        const seen = new Set<string>();
        return candidates.reduce<SearchResult[]>((results, { terms, label, crumb, page, row }) => {
            const id = `${label}|${crumb}`;
            if (!seen.has(id) && terms.some(matches)) {
                seen.add(id);
                results.push({ id, label, crumb, page, row });
            }
            return results;
        }, []);
    }, [query, candidates]);
};

export type { SearchResult };

export default useSettingsSearch;
