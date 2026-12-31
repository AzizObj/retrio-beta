// Copyright (C) 2026 The Noir Authors

import { cleanLibrary, readLibrary, type Library } from '../OnDevice';
import { room } from '../People/room';
import { withoutAddresses } from '../SubtitleSync';
import { restorePlaces, withoutLinks } from '../WatchProgress/places';

// What this app keeps on the device, in one file. The sign-in, the key of MDBList and the addresses of the add-ons, the
// sources and the posters, which can have a key too, stay out of it, because nobody knows where the file ends up.
const APP = 'noir';
const VERSION = 1;
const PLACES = 'watch-progress:';
const PICTURES = 'custom-avatar:';
const SUBTITLES = ['subtitleDelays', 'subtitleSegments'];
const CHOICES = 'series-sources';
const KEYS = ['animeUpscaler', 'custom-interface', 'custom-themes', 'mdblist-shown', 'player-extras-off', CHOICES, 'source-choice', ...SUBTITLES];
// The streaming server belongs to the computer, and no file may change when a profile locks.
const LEFT_OUT = ['streamingServerUrl', 'remoteHttps', 'profileLockTimeout', 'profileLockLastActivity'];

type Font = {
    fullName: string,
    data: ArrayBuffer,
};

type Values = Record<string, unknown>;

type Contents = {
    // The settings of the official app: the language, the subtitles and the player.
    settings: Values,
    entries: Record<string, string>,
    library: Library,
    fonts: Font[],
};

// Which catalogs somebody chose for the top of Home. Each has the address of its add-on.
const SPOTLIGHT = 'boardSpotlight';
const withCatalogs = (spotlight: unknown, catalogs: unknown) => isObject(spotlight) ? { ...spotlight, catalogs } : spotlight;

// These give everybody the same picture, so no key of somebody is in their addresses.
const PICTURE_HOSTS = ['image.tmdb.org', 'media.kitsu.io', 'media.kitsu.app'];
const isForEverybody = (poster: string) => {
    try {
        const { protocol, host, username, password, search } = new URL(poster);
        return protocol === 'https:' && PICTURE_HOSTS.includes(host) && !username && !password && !search;
    } catch (_e) {
        return false;
    }
};
// The app finds the poster of a title without one by its number.
const toPublicPoster = (poster: unknown) => typeof poster !== 'string' || isForEverybody(poster) ? poster : null;

const isObject = (value: unknown): value is Values => typeof value === 'object' && value !== null && !Array.isArray(value);

// A picture that comes from the network would tell somebody whenever the app opens.
const isOurs = (key: string, value: unknown): value is string => typeof value === 'string' &&
    (KEYS.includes(key) || key.startsWith(PLACES) || key.startsWith(`${CHOICES}:`) || (key.startsWith(PICTURES) && value.startsWith('data:image/')));

const isFont = (font: unknown): font is { fullName: string, data: string } => isObject(font) &&
    typeof font.fullName === 'string' && typeof font.data === 'string';

const STEP = 0x8000;

const toText = (data: ArrayBuffer) => {
    const bytes = new Uint8Array(data);
    let text = '';
    for (let start = 0; start < bytes.length; start += STEP) {
        text += String.fromCharCode.apply(null, Array.from(bytes.subarray(start, start + STEP)));
    }
    return btoa(text);
};

const toData = (text: string) => {
    const bytes = atob(text);
    const data = new Uint8Array(bytes.length);
    for (let index = 0; index < bytes.length; index++) data[index] = bytes.charCodeAt(index);
    return data.buffer as ArrayBuffer;
};

const withoutKeys = (key: string, value: string) => {
    if (key.startsWith(PLACES)) return withoutLinks(value);
    return SUBTITLES.includes(key) ? withoutAddresses(value) : value;
};

const readEntries = () => {
    const entries = room.keys().map((key): [string, string | null] => [key, room.getItem(key)]);
    return Object.fromEntries(entries
        .filter((entry): entry is [string, string] => isOurs(...entry))
        .map(([key, value]) => [key, withoutKeys(key, value)])) as Record<string, string>;
};

// An add-on can say anything else next to them, also its own address with a key in it.
const HINTS = ['isLive', 'defaultVideoId', 'featuredVideoId', 'hasScheduledVideos'];
const toPublicHints = (hints: unknown) => isObject(hints) ? Object.fromEntries(Object.entries(hints).filter(([name]) => HINTS.includes(name))) : {};

// The core remembers a title that somebody took out of the library. It is nobody's business any more.
const readTitles = () => Object.fromEntries(Object.entries(readLibrary())
    .filter(([, { removed, temp }]) => !removed || temp)
    .map(([id, title]) => [id, { ...title, poster: toPublicPoster(title.poster), behaviorHints: toPublicHints(title.behaviorHints) }])) as Library;

const createBackup = (settings: Values, fonts: Font[]): string => JSON.stringify({
    app: APP,
    version: VERSION,
    created: new Date().toISOString(),
    settings: Object.fromEntries(Object.entries(settings)
        .filter(([name]) => !LEFT_OUT.includes(name))
        .map(([name, value]) => [name, name === SPOTLIGHT ? withCatalogs(value, []) : value])),
    entries: readEntries(),
    library: readTitles(),
    fonts: fonts.map(({ fullName, data }) => ({ fullName, data: toText(data) })),
});

// Null when the file is something else, or comes from a newer app that keeps things in another way.
const readBackup = (text: string): Contents | null => {
    try {
        const backup: unknown = JSON.parse(text);
        if (!isObject(backup) || backup.app !== APP || typeof backup.version !== 'number' || backup.version > VERSION) return null;
        const entries = isObject(backup.entries) ? Object.entries(backup.entries) : [];
        return {
            settings: isObject(backup.settings) ? backup.settings : {},
            entries: Object.fromEntries(entries.filter(([key, value]) => isOurs(key, value))) as Record<string, string>,
            library: cleanLibrary(backup.library),
            fonts: Array.isArray(backup.fonts) ? backup.fonts.filter(isFont).map(({ fullName, data }) => ({ fullName, data: toData(data) })) : [],
        };
    } catch (_e) {
        return null;
    }
};

// Only what the app has a setting for, and only a value of the same kind. The core refuses all of them for one wrong.
const joinSettings = <T extends Values>(current: T, saved: Values): T => {
    const isSameKind = (name: string) => current[name] === null || saved[name] === null || typeof current[name] === typeof saved[name];
    const known = Object.keys(current).filter((name) => name in saved && !LEFT_OUT.includes(name) && isSameKind(name));
    const catalogs = isObject(current[SPOTLIGHT]) ? current[SPOTLIGHT].catalogs : [];
    return { ...current, ...Object.fromEntries(known.map((name) => [name, name === SPOTLIGHT ? withCatalogs(saved[name], catalogs) : saved[name]])) };
};

// All or nothing: a full storage puts back what was here and throws.
const restoreEntries = (entries: Record<string, string>) => {
    const before = Object.keys(entries).map((key): [string, string | null] => [key, room.getItem(key)]);
    try {
        Object.entries(entries).forEach(([key, value]) => {
            room.setItem(key, key.startsWith(PLACES) ? restorePlaces(room.getItem(key), value) : value);
        });
    } catch (error) {
        before.forEach(([key]) => room.removeItem(key));
        before.forEach(([key, value]) => {
            if (value !== null) room.setItem(key, value);
        });
        throw error;
    }
};

export { createBackup, joinSettings, readBackup, restoreEntries };
export type { Contents };
