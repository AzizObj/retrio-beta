// Copyright (C) 2026 The Noir Authors

import { joinAddons, joinNewest, joinTitles, type Addon } from '../Moving/choose';
import { OWNERS, withOwner } from '../Downloads/owners';
import { bringOthers } from '../Moving/others';
import { readRequest, writeRequest, writeResult } from '../Moving/request';
import { getPeople, stayHere } from '../People/people';
import { PERSON, createRoom, room } from '../People/room';
import { restorePlaces } from '../WatchProgress/places';
import { getSeriesKey, joinSeriesSources } from '../SourceChoice/seriesSource';

// The profile, the add-ons and the library belong to the core. It reads them once, when the app opens, and later
// writes over whatever somebody else put there. So a change to them waits for the next start, and is made before the
// core reads anything.
const LIBRARY_TO_RESTORE = 'library-to-restore';
// How often the app has started with it already, or that it gave up.
const RESTORING = 'library-restoring';
const GAVE_UP = 'gave-up';
const OF_ACCOUNT = 'of-account';
// What was there before the changes of this start, until the core has read them. It has to outlive an app that is closed
// in between: a core that cannot read something never starts again by itself.
const BEFORE = 'before-this-start';

const PROFILE = 'profile';
const LIBRARY = 'library';
const LIBRARY_RECENT = 'library_recent';
const LIBRARIES = [LIBRARY, LIBRARY_RECENT];
// The core keeps so many of the newest titles apart from the others.
const RECENT = 200;
// What the core keeps for one person, with the id of the account. Without an account the id is null.
const BUCKETS = [...LIBRARIES, 'streams', 'search_history', 'notifications', 'dismissed_events', 'content_settings', 'stream_presets', 'streaming_server_urls'];

const PLACES = 'watch-progress:';
const PICTURE = 'custom-avatar:';
const GUEST = 'guest';

// The core never answered about them, for example because the app was closed each time.
const MOST_STARTS = 4;
// First the add-ons stay away, and then nobody tries again.
const MOST_REFUSED = 2;

type Values = Record<string, unknown>;

type Room = ReturnType<typeof createRoom>;

// A title of the library, as the core writes it.
type Item = Values & {
    _id: string,
    _mtime: string,
    removed: boolean,
    temp: boolean,
};

type Library = Record<string, Item>;

type Bucket = {
    uid: string | null,
    items: Library,
};

// What a library has to get back. A second whole one would not always fit next to it.
type Difference = {
    uid: string | null,
    changed: Library,
    added: string[],
};

type StoredProfile = Values & {
    auth: { user: { _id: string } } | null,
    addons?: Partial<Addon>[],
    settings: Values,
    masterKey?: string,
};

const isObject = (value: unknown): value is Values => typeof value === 'object' && value !== null && !Array.isArray(value);

const isItem = (value: unknown): value is Item => isObject(value) && typeof value._id === 'string' &&
    typeof value._mtime === 'string' && !isNaN(Date.parse(value._mtime)) && isObject(value.state);

const isBucket = (value: Values | null): value is Bucket => value !== null && Object.keys(value).length === 2 &&
    (value.uid === null || typeof value.uid === 'string') && isObject(value.items);

const parse = (text: string | null): Values | null => {
    try {
        const value: unknown = JSON.parse(text ?? 'null');
        return isObject(value) ? value : null;
    } catch (_e) {
        return null;
    }
};

const cleanLibrary = (value: unknown): Library => {
    return isObject(value) ? Object.fromEntries(Object.entries(value).filter(([, item]) => isItem(item))) as Library : {};
};

// All of them are made at once, when it is known that there is a way back.
let planned = new Map<string, string | null>();

const change = (key: string, value: string | null) => {
    planned.set(key, value);
};

const get = (key: string) => planned.has(key) ? planned.get(key) ?? null : room.getItem(key);

const read = <T>(key: string) => parse(get(key)) as T | null;

const getOwner = () => read<StoredProfile>(PROFILE)?.auth?.user?._id ?? null;

const readSettings = (): Values => read<StoredProfile>(PROFILE)?.settings ?? {};

// With the same time the later library has it, and that is the smaller part of the core: it is written more often.
const joinLibraries = (libraries: Library[]): Library => {
    const joined = new Map<string, Item>();
    libraries.forEach((library) => Object.entries(library).forEach(([id, item]) => {
        const before = joined.get(id);
        if (before === undefined || Date.parse(item._mtime) >= Date.parse(before._mtime)) joined.set(id, item);
    }));
    return Object.fromEntries(joined);
};

// The library of whoever uses the app now.
const readLibrary = (): Library => {
    const owner = getOwner();
    const buckets = LIBRARIES.map((key) => read<Bucket>(key)).filter((bucket): bucket is Bucket => bucket !== null && bucket.uid === owner);
    return joinLibraries(buckets.map(({ items }) => cleanLibrary(items)));
};

// In the parts of the core, so its first save needs no more room than there is: the newest titles, and the others.
const splitLibrary = (items: Library): [string, string | null] => {
    const all = Object.entries(items).sort(([, one], [, other]) => Date.parse(other._mtime) - Date.parse(one._mtime));
    const toBucket = (part: [string, Item][]) => JSON.stringify({ uid: null, items: Object.fromEntries(part) });
    return [toBucket(all.slice(0, RECENT)), all.length > RECENT ? toBucket(all.slice(RECENT)) : null];
};

const changeLibrary = (items: Library) => {
    const [recent, others] = splitLibrary(items);
    change(LIBRARY_RECENT, recent);
    change(LIBRARY, others);
};

const compare = (key: string, value: string | null): string | null | Difference => {
    const text = room.getItem(key);
    const [before, after] = LIBRARIES.includes(key) ? [parse(text), parse(value)] : [null, null];
    if (!isBucket(before) || !isBucket(after)) return text;
    const isSame = (id: string) => JSON.stringify(before.items[id]) === JSON.stringify(after.items[id]);
    return {
        uid: before.uid,
        changed: Object.fromEntries(Object.entries(before.items).filter(([id]) => !isSame(id))),
        added: Object.keys(after.items).filter((id) => !Object.hasOwn(before.items, id)),
    };
};

// The same comes out when the library has it all back already. One that nobody can read stays as it is: a few titles in
// its place would look like all of them.
const goBack = (text: string | null, { uid, changed, added }: Difference): string | null => {
    const bucket = parse(text);
    if (!isBucket(bucket)) return text;
    const { items } = bucket;
    const gone = new Set(added);
    const kept = Object.entries(items).filter(([id]) => !gone.has(id));
    return JSON.stringify({ uid, items: Object.fromEntries(kept.concat(Object.entries(changed))) });
};

// What gets smaller comes first, so there is room for the others.
const putAll = (storage: Room, values: [string, string | null][]) => values
    .map(([key, value]): [string, string | null, number] => [key, value, (value?.length ?? -key.length) - (storage.getItem(key)?.length ?? -key.length)])
    .sort(([, , one], [, , other]) => one - other)
    .forEach(([key, value]) => value === null ? storage.removeItem(key) : storage.setItem(key, value));

const makeChanges = () => {
    const changes = Array.from(planned);
    planned = new Map();
    if (changes.length === 0) return;
    room.setItem(BEFORE, JSON.stringify(Object.fromEntries(changes.map(([key, value]) => [key, compare(key, value)]))));
    putAll(room, changes);
};

// False when nothing was changed.
const undoChanges = (storage: Room = room) => {
    planned = new Map();
    const before = parse(storage.getItem(BEFORE)) as Record<string, string | null | Difference> | null;
    if (before === null) return false;
    putAll(storage, Object.entries(before).map(([key, value]) => [key, isObject(value) ? goBack(storage.getItem(key), value as Difference) : value]));
    storage.removeItem(BEFORE);
    return true;
};

const getRooms = () => [null, ...getPeople().people.map(({ id }) => id)].map(createRoom);

// Whatever the core has not read yet can still go back, so no other device may hear of it. They hear of everybody here.
const isUnsure = () => getRooms().some((storage) => storage.getItem(BEFORE) !== null);

// A start that did not get to its end leaves its changes behind, in the room of whoever was here then. Nobody may read
// anything before they are gone.
const undoLeftovers = () => getRooms().forEach((storage) => {
    try {
        undoChanges(storage);
    } catch (error) {
        console.error('OnDevice', 'A room could not go back', error);
    }
});

const moveToDevice = () => {
    const profile = read<StoredProfile>(PROFILE);
    const owner = getOwner();
    if (profile === null || owner === null) return;

    BUCKETS.forEach((key) => {
        const bucket = read<Bucket>(key);
        if (bucket?.uid === owner) change(key, JSON.stringify({ ...bucket, uid: null }));
    });

    room.keys().filter((key) => key.startsWith(`${PLACES}${owner}:`)).forEach((key) => {
        const target = key.replace(`${PLACES}${owner}:`, `${PLACES}${GUEST}:`);
        const places = restorePlaces(get(target), get(key) ?? '{}');
        change(key, null);
        change(target, places);
    });

    const choices = get(getSeriesKey(owner));
    if (choices !== null) {
        change(getSeriesKey(owner), null);
        change(getSeriesKey(null), joinSeriesSources(get(getSeriesKey(null)), choices));
    }

    if (PERSON === null) change(OWNERS, withOwner(get(OWNERS), { owner, to: GUEST }));

    // Everybody else on this device has a picture under their own name, and the one of the account stays for the first person.
    const picture = PERSON === null ? get(PICTURE + owner) : null;
    if (picture !== null) {
        change(PICTURE + owner, null);
        change(PICTURE + GUEST, picture);
    }

    const { masterKey: _masterKey, ...others } = profile;
    change(PROFILE, JSON.stringify({ ...others, auth: null, addonsLocked: false }));
};

const stopRestoring = () => {
    if (room.getItem(LIBRARY_TO_RESTORE) === null) return false;
    room.removeItem(LIBRARY_TO_RESTORE);
    room.removeItem(RESTORING);
    return true;
};

// The person heard already that the backup is restored, so they have to hear this too.
const giveUpRestoring = (reason = GAVE_UP) => {
    if (stopRestoring()) room.setItem(RESTORING, reason);
};

const restoreLibrary = () => {
    const saved = room.getItem(LIBRARY_TO_RESTORE);
    if (saved === null) return;
    // An account has its library, and sends every change of it to its other devices.
    if (getOwner() !== null) {
        giveUpRestoring(OF_ACCOUNT);
        return;
    }
    const starts = Number(room.getItem(RESTORING)) || 0;
    if (starts >= MOST_STARTS) {
        giveUpRestoring();
        return;
    }
    room.setItem(RESTORING, String(starts + 1));
    changeLibrary(joinTitles(readLibrary(), cleanLibrary(JSON.parse(saved)), joinNewest) as Library);
};

// The library and the add-ons of an account come to whoever uses the app now, next to what they have here. The account itself
// is not touched, but the app is not signed in to it any more: it would send the library here back there.
const moveIn = () => {
    const request = readRequest();
    if (request === null) return;
    const { titles, starts, refused } = request;
    if (refused >= MOST_REFUSED || starts >= MOST_STARTS) {
        writeResult(request, false);
        return;
    }
    writeRequest({ ...request, starts: starts + 1 });
    const addons = refused === 0 ? request.addons : [];

    moveToDevice();
    if (Object.keys(titles).length > 0) changeLibrary(joinTitles(readLibrary(), titles));
    const saved = read<StoredProfile>(PROFILE);
    // The rooms of the others are made after this one, so it has to be there for them too.
    if (addons.length > 0 || saved === null && request.others.length > 0) {
        const profile = saved ?? { auth: null, ...request.here };
        change(PROFILE, JSON.stringify({ ...profile, addons: joinAddons(profile.addons ?? [], addons) }));
    }
};

// The core has read everything, so what is here now stays. Until then all that waits is still there for another start.
const finishStart = () => {
    room.removeItem(BEFORE);
    stopRestoring();
    const request = readRequest();
    if (request === null || request.starts === 0) return;
    writeResult(request, true, bringOthers(request.others, request.own));
};

// The core cannot read what was put there for it. False when that is not why it does not start.
const refuseStart = () => {
    if (!undoChanges()) return false;
    giveUpRestoring();
    const request = readRequest();
    if (request !== null) {
        writeRequest({ ...request, refused: request.refused + 1 });
        stayHere();
    }
    return true;
};

// Null when nothing went wrong. Only once.
const takeRestoreFailure = () => {
    const reason = room.getItem(RESTORING);
    if (reason !== GAVE_UP && reason !== OF_ACCOUNT) return null;
    room.removeItem(RESTORING);
    return reason;
};

// Runs before the core. All or nothing.
const prepareStart = () => {
    undoChanges();
    try {
        restoreLibrary();
        moveIn();
        makeChanges();
    } catch (error) {
        console.error('OnDevice', 'Nothing was moved', error);
        undoChanges();
        giveUpRestoring();
        const request = readRequest();
        if (request !== null) writeResult(request, false);
    }
};

export { LIBRARY_TO_RESTORE, cleanLibrary, finishStart, isUnsure, joinLibraries, prepareStart, readLibrary, readSettings, refuseStart, splitLibrary, takeRestoreFailure, undoChanges, undoLeftovers };
export type { Library };
