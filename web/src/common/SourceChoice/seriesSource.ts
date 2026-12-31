// Copyright (C) 2026 The Noir Authors

import { room } from '../People/room';

// The source that the person took by hand for a series, so that every other episode comes from the same one. It is only
// described: a link, a group and a torrent can hold a key of the person, or tell what they watch, so none is kept.
export type Release = {
    // The id that the add-on calls itself by. Its address can hold a key.
    addon: string | null,
    quality: string | null,
    // What it was made from: "BluRay", "WEB-DL".
    release: string | null,
    // What the names of all files of the same release have in common.
    pack: string | null,
};

export type SeriesSource = Release & {
    // The releases that the person left soon for another one.
    left: string[],
};

const STORAGE_KEY = 'series-sources';
// The oldest ones make room.
const MOST_SERIES = 300;
const MOST_LEFT = 10;

type Stored = Record<string, SeriesSource>;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const toText = (value: unknown) => typeof value === 'string' && value.length <= 300 ? value : null;

// Anything else that is stored is left out.
const clean = (value: unknown): SeriesSource | null => {
    if (!isObject(value)) return null;
    const { addon, quality, release, pack, left } = value;
    return {
        addon: toText(addon),
        quality: toText(quality),
        release: toText(release),
        pack: toText(pack),
        left: Array.isArray(left) ? left.filter((one): one is string => toText(one) !== null).slice(-MOST_LEFT) : [],
    };
};

let account: string | null = null;
export const getSeriesKey = (id: string | null) => id === null ? STORAGE_KEY : `${STORAGE_KEY}:${id}`;

const read = (saved: string | null): Stored => {
    try {
        const stored: unknown = JSON.parse(saved ?? '{}');
        const found = isObject(stored) ? Object.entries(stored) : [];
        return Object.fromEntries(found.map(([id, value]) => [id, clean(value)]).filter((entry): entry is [string, SeriesSource] => entry[1] !== null));
    } catch {
        return {};
    }
};

// What the same person took in an account and here. The account is what they used last.
export const joinSeriesSources = (here: string | null, fromAccount: string | null): string => JSON.stringify({ ...read(here), ...read(fromAccount) });

// Somebody can bring them from an account while the app starts, so nobody reads them before the first question.
let sources: Stored | null = null;
const getSources = () => {
    sources ??= read(room.getItem(getSeriesKey(account)));
    return sources;
};

const listeners = new Set<() => void>();

// Every account has its own, like the places in the videos, and nothing of it stays here after it signs out.
export const setSeriesAccount = (id: string | null) => {
    if (id === account) return;
    // The other profiles of the account go with it.
    if (id === null) room.keys().filter((key) => key.startsWith(`${STORAGE_KEY}:`)).forEach((key) => room.removeItem(key));
    account = id;
    sources = null;
    listeners.forEach((listener) => listener());
};

export const getSeriesSource = (titleId: string | null | undefined): SeriesSource | null =>
    typeof titleId === 'string' && Object.prototype.hasOwnProperty.call(getSources(), titleId) ? getSources()[titleId] : null;

export const subscribeToSeriesSources = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

// The one that was left is null when nothing played before, or when it played long enough to have been fine.
export const rememberSeriesSource = (titleId: string, chosen: Release, leftPack: string | null) => {
    const before = getSeriesSource(titleId)?.left ?? [];
    const { addon, quality, release, pack } = clean(chosen) ?? chosen;
    // Whoever takes a source again has forgiven it.
    const left = [...before.filter((one) => one !== leftPack), ...leftPack !== null ? [leftPack] : []].filter((one) => one !== pack).slice(-MOST_LEFT);
    const others = Object.entries(getSources()).filter(([id]) => id !== titleId).slice(-(MOST_SERIES - 1));
    sources = Object.fromEntries([...others, [titleId, { addon, quality, release, pack, left }]]);
    try {
        room.setItem(getSeriesKey(account), JSON.stringify(sources));
    } catch (error) {
        // The storage is full. It is remembered until the app closes.
        console.error('The source of the series is not saved', error);
    }
    listeners.forEach((listener) => listener());
};
