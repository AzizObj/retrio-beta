// Copyright (C) 2026 The Noir Authors

import { PERSON, room } from '../People/room';
import { toOwner } from '../Sync/records';
import { noteRemoved } from '../Sync/removed';
import { isOver } from './rules';

// Where a person stopped in an episode or a film, and how to go on from there. The times are in milliseconds.
type Place = {
    // 0 is the beginning: the episode that comes next, or one that is finished.
    time: number,
    // 0 until the player knows it.
    duration: number,
    // Where the credits start. Null until the duration is known.
    credits: number | null,
    updated: number,
    // The player with the same source.
    link: string | null,
    // How big its file is, in bytes. Null when the player does not know it.
    size: number | null,
    // S1 E5
    label: string | null,
    // The episode had the mark of a watched one.
    watched: boolean,
    // The library may still have any time up to this one. While a video plays, it is saved less often than the place.
    // 0 when both are the same.
    reached: number,
    // The source of the link is the right episode for sure, or the person took it by hand, so nobody has to doubt it again.
    checked: boolean,
    // It was looked at before it was called checked. A film that was saved without this was only taken for the right one.
    judged: boolean,
};

// By the id of the episode. A film has one place, with the id of the film.
type Places = Record<string, Place>;

// The library keeps one place for a whole title, and forgets it as soon as another episode is opened. This device
// keeps one for every episode. Each title has its own entry, so it stays a small one to save while a video plays.
const STORAGE_PREFIX = 'watch-progress';
const GUEST = 'guest';
const MAX_TITLES = 300;
// About a season, for whoever jumps between its episodes.
const MAX_PLACES = 24;

// Whoever comes back to the credits after days wants to start again.
const CREDITS_LIFETIME = 3 * 24 * 60 * 60 * 1000;

const NO_PLACE: Place = { time: 0, duration: 0, credits: null, updated: 0, link: null, size: null, label: null, watched: false, reached: 0, checked: false, judged: false };
const NO_PLACES: Places = {};

const cache = new Map<string, Places>();
const listeners = new Set<() => void>();
let account = GUEST;

const isTime = (value: unknown): value is number => typeof value === 'number' && isFinite(value) && value >= 0;

// The link becomes the address of a button, and a restored backup can come from anywhere.
const isPlayerLink = (value: unknown): value is string => typeof value === 'string' && value.startsWith('#/');

const cleanPlace = ({ time, duration, credits, updated, link, size, label, watched, reached, checked, judged }: Place): Place => ({
    time,
    duration,
    credits: isTime(credits) ? credits : null,
    updated,
    link: isPlayerLink(link) ? link : null,
    size: isTime(size) ? size : null,
    label: typeof label === 'string' ? label : null,
    watched: watched === true,
    reached: isTime(reached) ? reached : 0,
    checked: checked === true && isPlayerLink(link),
    judged: judged === true,
});

// Nobody has to doubt the source of this place again. A film that was called checked before anybody looked at its name is looked at once.
const isTrusted = (place: Place | undefined, isFilm: boolean): boolean => place?.checked === true && (place.judged || !isFilm);

// Drops whatever is not a place, so a damaged entry never breaks a page.
const cleanPlaces = (value: unknown): Places => {
    if (typeof value !== 'object' || value === null) return NO_PLACES;
    const entries = Object.entries(value as Places)
        .filter(([, place]) => place && isTime(place.time) && isTime(place.duration) && isTime(place.updated))
        .map(([id, place]) => [id, cleanPlace(place)]);
    return Object.fromEntries(entries);
};

const forgetOld = (places: Places): Places => Object.fromEntries(Object.entries(places).map(([id, place]) => {
    const isForgotten = isOver(place) && Date.now() - place.updated > CREDITS_LIFETIME;
    return [id, isForgotten ? { ...place, time: 0 } : place];
}));

const getAccountPrefix = () => `${STORAGE_PREFIX}:${account}:`;

const getKeys = () => room.keys().filter((key) => key.startsWith(getAccountPrefix()));

// As they were saved.
const parseSaved = (text: string | null): Places => {
    try {
        return cleanPlaces(JSON.parse(text ?? '{}'));
    } catch (_e) {
        return NO_PLACES;
    }
};

const parse = (text: string | null): Places => forgetOld(parseSaved(text));

const read = (key: string) => parse(room.getItem(key));

const keepNewest = <T>(entries: [string, T][], getUpdated: (value: T) => number, count: number): [string, T][] => {
    return entries.length <= count ? entries : [...entries].sort(([, a], [, b]) => getUpdated(b) - getUpdated(a)).slice(0, count);
};

const keepPlaces = (places: Places): Places => Object.fromEntries(keepNewest(Object.entries(places), ({ updated }) => updated, MAX_PLACES));

const getUpdated = (places: Places) => Math.max(0, ...Object.values(places).map(({ updated }) => updated));

const keepTitles = (titles: [string, Places][]) => keepNewest(titles, getUpdated, MAX_TITLES);

const removeTitle = (key: string) => {
    cache.delete(key);
    room.removeItem(key);
};

// Forgets the oldest titles, so that `count` of them stay next to the one with this key.
const makeRoom = (newKey: string, count: number) => {
    const titles = getKeys().filter((key) => key !== newKey).map((key): [string, Places] => [key, read(key)]);
    const kept = new Map(keepNewest(titles, getUpdated, count));
    titles.filter(([key]) => !kept.has(key)).forEach(([key]) => removeTitle(key));
};

// A full storage gives up its oldest titles, one after the other, for the one that plays.
const store = (key: string, places: Places) => {
    const text = JSON.stringify(places);
    for (let others = getKeys().filter((other) => other !== key).length; ; others--) {
        try {
            room.setItem(key, text);
            return;
        } catch (error) {
            if (others <= 0) throw error;
            makeRoom(key, others - 1);
        }
    }
};

const notify = () => listeners.forEach((listener) => listener());

// The same object until something changes, so a component can compare it.
const getPlaces = (titleId: string): Places => {
    const key = getAccountPrefix() + titleId;
    const places = cache.get(key) ?? read(key);
    cache.set(key, places);
    return places;
};

const setPlaces = (titleId: string, places: Places) => {
    const key = getAccountPrefix() + titleId;
    const kept = keepPlaces(places);
    try {
        if (Object.keys(kept).length === 0) {
            room.removeItem(key);
        } else {
            if (room.getItem(key) === null) makeRoom(key, MAX_TITLES - 1);
            store(key, kept);
        }
    } catch (error) {
        console.error('WatchProgress', 'Failed to save the places', error);
    }
    cache.set(key, kept);
    notify();
};

const savePlace = (titleId: string, videoId: string, place: Place) => {
    setPlaces(titleId, { ...getPlaces(titleId), [videoId]: place });
};

// The other devices of the person forget them too. The old ones that only make room here stay there.
// It comes after the removal, which leaves room for it when the storage is full.
const noteForgotten = (...name: string[]) => noteRemoved([toOwner(PERSON, account !== GUEST ? account : null), 'place', ...name]);

const forgetPlace = (titleId: string, videoId: string) => {
    const { [videoId]: place, ...others } = getPlaces(titleId);
    if (place === undefined) return;
    setPlaces(titleId, others);
    noteForgotten(titleId, videoId);
};

const forgetTitle = (titleId: string) => {
    setPlaces(titleId, NO_PLACES);
    noteForgotten(titleId);
};

// Somebody marked these episodes or the whole title as watched, so nothing is left to go on with.
const finishPlaces = (titleId: string, videoIds = Object.keys(getPlaces(titleId))) => {
    const places = getPlaces(titleId);
    const finished = videoIds
        .filter((id) => places[id]?.time > 0)
        .map((id): [string, Place] => [id, { ...places[id], time: 0, watched: true, updated: Date.now() }]);
    if (finished.length > 0) setPlaces(titleId, { ...places, ...Object.fromEntries(finished) });
};

// One entry of a backup together with the one of this device. The newer place of every episode stays.
const restorePlaces = (current: string | null, saved: string): string => {
    const places = parse(current);
    const newer = Object.entries(parse(saved)).filter(([id, { updated }]) => places[id] === undefined || updated > places[id].updated);
    return JSON.stringify(keepPlaces({ ...places, ...Object.fromEntries(newer) }));
};

// The link has the address of the source, and some add-ons put a private key in there.
const withoutLinks = (saved: string): string => {
    return JSON.stringify(Object.fromEntries(Object.entries(parse(saved)).map(([id, place]) => [id, { ...place, link: null, size: null, checked: false }])));
};

// Every account has its own places. Like in the core, nothing of it stays here after it signs out.
const setAccount = (id: string | null) => {
    if (id === null && account !== GUEST) getKeys().forEach(removeTitle);
    account = id ?? GUEST;
    notify();
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

window.addEventListener('storage', ({ key }) => {
    if (key?.startsWith(STORAGE_PREFIX)) {
        cache.delete(key);
        notify();
    }
});

export { NO_PLACE, NO_PLACES, cleanPlaces, finishPlaces, forgetPlace, forgetTitle, getPlaces, isTrusted, keepPlaces, keepTitles, parseSaved, restorePlaces, savePlace, setAccount, setPlaces, subscribe, withoutLinks };
export type { Place, Places };
