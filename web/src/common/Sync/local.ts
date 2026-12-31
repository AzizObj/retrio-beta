// Copyright (C) 2026 The Noir Authors

import { joinMarks } from '../Moving/choose';
import { getEpisodes, joinEpisodes, listEpisodes } from '../Moving/episodes';
import { cleanLibrary, joinLibraries, type Library } from '../OnDevice/onDevice';
import { cleanPerson, furnish, getPeople, isPerson, setPeople, type Person } from '../People/people';
import { ENTRIES, SETTINGS } from '../People/likes';
import { createRoom } from '../People/room';
import { cleanPlaces, keepPlaces, keepTitles, parseSaved, type Place, type Places } from '../WatchProgress/places';
import { DEVICE, fromKey, isObject, toKey, toOwner, type Local, type Pieces } from './records';

// The rooms of the people of this device as pieces, and the way back. It runs before the core reads anything, so it can
// write to the storage. The library of an account belongs to the account, and nobody writes to it from here.
const GUEST = 'guest';
const PLACES = 'watch-progress:';
const PROFILE = 'profile';
const LIBRARY = 'library';
const LIBRARIES = [LIBRARY, 'library_recent'];

// Those that can be nothing.
const LANGUAGES = ['audioLanguage', 'secondaryAudioLanguage', 'subtitlesLanguage', 'secondarySubtitlesLanguage'];
const BYTES = ['subtitlesSize', 'subtitlesOffset', 'subtitlesOpacity'];

type Values = Record<string, unknown>;

type Room = {
    name: string,
    // The id of the account.
    account: string | null,
    storage: ReturnType<typeof createRoom>,
};

const parse = (text: string | null): Values | null => {
    try {
        const value: unknown = JSON.parse(text ?? 'null');
        return isObject(value) ? value : null;
    } catch (_e) {
        return null;
    }
};

// Undefined for what is no JSON.
const parseValue = (text: string | null): unknown => {
    try {
        return text !== null ? JSON.parse(text) : undefined;
    } catch (_e) {
        return undefined;
    }
};

// The core refuses all settings for one that it cannot read.
const isSetting = (key: string, value: unknown, now: unknown) => {
    if (LANGUAGES.includes(key)) return value === null || typeof value === 'string';
    if (typeof value === 'number') return typeof now === 'number' && Number.isInteger(value) && value >= 0 && value <= (BYTES.includes(key) ? 0xff : 0xffffffff);
    return value !== null && typeof value === typeof now;
};

const openRoom = (person: string | null): Room => {
    const storage = createRoom(person);
    const profile = parse(storage.getItem(PROFILE));
    const user = isObject(profile?.auth) && isObject(profile.auth.user) ? profile.auth.user : null;
    const account = typeof user?._id === 'string' ? user._id : null;
    return { name: toOwner(person, account), account, storage };
};

const getRooms = () => [null, ...getPeople().people.map(({ id }) => id)].map(openRoom);

// Whose things can be read and changed here now. Who is signed out has some that nobody sees.
const getOwners = () => [DEVICE, ...getRooms().map(({ name }) => name)];

const getPlacesPrefix = ({ account }: Room) => `${PLACES}${account ?? GUEST}:`;

// The address of a source can have a key in it, and leads nowhere on another device.
const withoutSource = (place: Place): Place => ({ ...place, link: null, size: null, checked: false });
const toText = (place: Place) => JSON.stringify(withoutSource(place));

const WATCHED = '1';

// The watched episodes travel one by one: two devices that were apart, and each watched another one, both keep theirs.
const withEpisodes = (title: Library[string], ids: string[]): Library[string] => {
    const state = title.state as Values;
    if (getEpisodes(title) !== null) return { ...title, state: { ...state, watchedVideos: joinEpisodes(ids) } };
    // Its marks are of a time when nobody knew the ids. They wait until the core knows the episodes.
    const { watched = null, otherMarks } = state;
    const marks = (Array.isArray(otherMarks) ? otherMarks : []).concat(watched ?? []);
    return ids.length === 0 ? title : { ...title, state: { ...state, watchedVideos: joinEpisodes(ids), ...(marks.length > 0 ? { otherMarks: marks } : {}) } };
};

// The newer one comes in the place of the other, but marks that still wait for the core never go with it.
const keepMarks = (title: Library[string], before: Library[string]): Library[string] => {
    const { otherMarks: _marks, ...state } = title.state as Values;
    return { ...title, state: { ...state, ...joinMarks(title, before).marks } };
};

const readTitles = ({ storage, account }: Room): Library => {
    const buckets = account === null ? LIBRARIES.map((key) => parse(storage.getItem(key))) : [];
    return joinLibraries(buckets.filter((bucket) => bucket !== null && bucket.uid === null).map((bucket) => cleanLibrary(bucket?.items)));
};

const readRoom = (room: Room): Local => {
    const { name, storage } = room;
    const local: Local = {};
    Object.entries(readTitles(room)).forEach(([id, item]) => {
        const episodes = getEpisodes(item);
        const title = episodes !== null ? withEpisodes(item, []) : item;
        local[toKey(name, 'title', id)] = { value: JSON.stringify(title), at: Date.parse(item._mtime) };
        listEpisodes(episodes ?? []).forEach((video) => {
            local[toKey(name, 'episode', id, video)] = { value: WATCHED, at: Date.parse(item._mtime) };
        });
    });
    const prefix = getPlacesPrefix(room);
    storage.keys().filter((key) => key.startsWith(prefix)).forEach((key) => {
        Object.entries(parseSaved(storage.getItem(key))).forEach(([video, place]) => {
            local[toKey(name, 'place', key.slice(prefix.length), video)] = { value: toText(place), at: place.updated };
        });
    });
    ENTRIES.forEach((key) => {
        const value = storage.getItem(key);
        if (value !== null) local[toKey(name, 'entry', key)] = { value, at: null };
    });
    const settings = parse(storage.getItem(PROFILE))?.settings;
    SETTINGS.filter((key) => isObject(settings) && settings[key] !== undefined).forEach((key) => {
        local[toKey(name, 'setting', key)] = { value: JSON.stringify((settings as Values)[key]), at: null };
    });
    return local;
};

const readLocal = (): Local => {
    const people = getPeople().people.map((person): [string, Local[string]] => [toKey(DEVICE, 'person', person.id), { value: JSON.stringify(cleanPerson(person)), at: null }]);
    return Object.assign(Object.fromEntries(people), ...getRooms().map(readRoom));
};

const applyPeople = (news: Pieces) => {
    const changed = Object.entries(news)
        .map(([key, { value }]): [string[] | null, Values | null] => [fromKey(key), parse(value)])
        .filter(([key]) => key?.[0] === DEVICE && key[1] === 'person')
        .map(([key, person]): [string, Person | null] => [key?.[2] ?? '', isPerson(person as Partial<Person> | null) ? cleanPerson(person as Person) : null]);
    if (changed.length === 0) return;

    const before = getPeople().people;
    const others = before.filter(({ id }) => !changed.some(([changedId]) => changedId === id));
    const next = changed.filter((entry): entry is [string, Person] => entry[1] !== null && entry[1].id === entry[0]).map(([, person]) => person);
    next.filter(({ id }) => !before.some((person) => person.id === id)).forEach(({ id }) => furnish(id, false));
    // In the same order on every device.
    setPeople([...others, ...next].sort((a, b) => a.id < b.id ? -1 : 1));
    before.filter(({ id }) => !next.concat(others).some((person) => person.id === id)).forEach(({ id }) => createRoom(id).clear());
};

const keepLibrary = (room: Room, titles: Library, episodes: [string[], string | null][]) => {
    const before = new Map(Object.entries(readTitles(room)));
    const after = new Map(Object.entries(titles));
    const changed = new Set(Array.from(after.keys()).concat(episodes.map(([[, , id]]) => id)));
    const watched = new Map(Array.from(changed).map((id): [string, Set<string>] => {
        const title = before.get(id);
        return [id, new Set(listEpisodes(title !== undefined ? getEpisodes(title) ?? [] : []))];
    }));
    episodes.forEach(([[, , id, video], value]) => {
        if (video === undefined) return;
        if (value !== null) watched.get(id)?.add(video);
        else watched.get(id)?.delete(video);
    });
    watched.forEach((ids, id) => {
        const [title, old] = [after.get(id), before.get(id)];
        const next = title !== undefined && old !== undefined ? keepMarks(title, old) : title ?? old;
        if (next !== undefined) after.set(id, withEpisodes(next, Array.from(ids)));
    });
    if (after.size === 0) return;

    // The core has two parts, and reads the newer title of the two, or the one of the second part. So a title changes
    // wherever it is, and nothing moves from one part to the other: whatever cannot be saved leaves the rest as it was.
    LIBRARIES.forEach((key) => {
        const bucket = parse(room.storage.getItem(key));
        const items = new Map(Object.entries(bucket?.uid === null ? cleanLibrary(bucket.items) : {}));
        const changed = Array.from(after).filter(([id]) => key === LIBRARY || items.has(id));
        if (changed.length === 0) return;
        changed.forEach(([id, title]) => items.set(id, title));
        room.storage.setItem(key, JSON.stringify({ uid: null, items: Object.fromEntries(items) }));
    });
};

const applyRoom = (room: Room, news: Pieces) => {
    const { name, storage, account } = room;
    const mine = Object.entries(news).map(([key, { value }]): [string[], string | null] => [fromKey(key) ?? [], value]).filter(([[owner]]) => owner === name);
    const ofKind = (kind: string) => mine.filter(([key]) => key[1] === kind);

    const titles = cleanLibrary(Object.fromEntries(ofKind('title').map(([[, , id], value]) => [id, parse(value)])));
    // The library of an account stays even when its sign-in cannot be read.
    const isOfGuest = account === null && (parse(storage.getItem(LIBRARY))?.uid ?? null) === null;
    if (isOfGuest) keepLibrary(room, titles, ofKind('episode'));

    const places = new Map<string, [string, Place | null][]>();
    ofKind('place').forEach(([[, , title, video], value]) => {
        if (video === undefined) return;
        const { place } = cleanPlaces({ place: parse(value) });
        places.set(title, [...places.get(title) ?? [], [video, place !== undefined ? withoutSource(place) : null]]);
    });
    if (places.size > 0) {
        const prefix = getPlacesPrefix(room);
        const saved = new Map(storage.keys().filter((key) => key.startsWith(prefix)).map((key): [string, Places] => [key, parseSaved(storage.getItem(key))]));
        places.forEach((changes, title) => {
            const all = Object.entries({ ...saved.get(prefix + title), ...Object.fromEntries(changes) });
            saved.set(prefix + title, keepPlaces(Object.fromEntries(all.filter((entry): entry is [string, Place] => entry[1] !== null))));
        });
        const kept = new Map(keepTitles(Array.from(saved).filter(([, places]) => Object.keys(places).length > 0)));
        saved.forEach((_places, key) => {
            if (!kept.has(key)) storage.removeItem(key);
        });
        places.forEach((_changes, title) => {
            const places = kept.get(prefix + title);
            if (places !== undefined) storage.setItem(prefix + title, JSON.stringify(places));
        });
    }

    ofKind('entry').filter(([[, , key]]) => ENTRIES.includes(key)).forEach(([[, , key], value]) => {
        value !== null ? storage.setItem(key, value) : storage.removeItem(key);
    });

    const profile = parse(storage.getItem(PROFILE));
    if (!isObject(profile?.settings)) return;
    const settings = profile.settings;
    const changed = ofKind('setting').map(([[, , key], value]): [string, unknown] => [key, parseValue(value)])
        .filter(([key, value]) => SETTINGS.includes(key) && key in settings && isSetting(key, value, settings[key]));
    if (changed.length > 0) storage.setItem(PROFILE, JSON.stringify({ ...profile, settings: { ...settings, ...Object.fromEntries(changed) } }));
};

const applyNews = (news: Pieces) => {
    applyPeople(news);
    getRooms().forEach((room) => applyRoom(room, news));
};

export { applyNews, getOwners, readLocal };
