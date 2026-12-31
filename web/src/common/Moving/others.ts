// Copyright (C) 2026 The Noir Authors

import { noteOwner } from '../Downloads/owners';
import { cleanLibrary, joinLibraries, splitLibrary, type Library } from '../OnDevice/onDevice';
import { ENTRIES, SETTINGS } from '../People/likes';
import { furnish, getPeople, setOwn, setPeople, type Own, type Person } from '../People/people';
import { PERSON, createRoom, room } from '../People/room';
import { restorePlaces } from '../WatchProgress/places';
import { joinAddons, joinTitles, type Addon, type Lost } from './choose';
import { getSeriesKey, joinSeriesSources } from '../SourceChoice/seriesSource';

// The other profiles of an account. Each one becomes a person of this device, with a room of their own. No core reads such a
// room while the first person is here, so it can be filled at any time.
export type Other = Pick<Person, 'name' | 'avatar' | 'gravatarHash' | 'canManageAddons' | 'pin'> & {
    // Of the profile in the account.
    id: string,
    titles: Library,
    addons: Addon[],
    lost: Lost,
};

// By their names, and what of them the app could not read.
export type Arrived = {
    came: string[],
    left: string[],
    lost: Lost[],
    // The person of now had a PIN, and there was no room to keep it here.
    isOpen: boolean,
};

type Values = Record<string, unknown>;
type Room = ReturnType<typeof createRoom>;
type StoredProfile = { addons: Partial<Addon>[], settings: Values, inactiveSettings?: Record<string, Values> };

const LIBRARIES = ['library', 'library_recent'];
const PLACES = 'watch-progress:';
const PICTURE = 'custom-avatar:';

// The same one on every device, so nobody is there twice when each of them brings the account. An id of Nuvio says already
// where it is from.
const toPerson = (id: string) => id.startsWith('nuvio-') ? id : `stremio-${id}`;

const parse = <T>(text: string | null) => JSON.parse(text ?? 'null') as T | null;

const pick = (values: Values = {}, keys: string[]) => Object.fromEntries(Object.entries(values).filter(([key]) => keys.includes(key)));

const readLibrary = (storage: Room) => joinLibraries(LIBRARIES.map((key) => cleanLibrary(parse<{ items?: unknown }>(storage.getItem(key))?.items)));

// A room is filled as a whole, or it stays as it was.
const putAll = (storage: Room, values: [string, string | null][]) => {
    const before = values.map(([key]): [string, string | null] => [key, storage.getItem(key)]);
    const put = ([key, value]: [string, string | null]) => value === null ? storage.removeItem(key) : storage.setItem(key, value);
    try {
        values.forEach(put);
    } catch (error) {
        values.forEach(([key]) => storage.removeItem(key));
        before.forEach(put);
        throw error;
    }
};

const bring = ({ id, titles, addons, name, avatar, gravatarHash, canManageAddons, pin }: Other) => {
    const { people } = getPeople();
    const mine = toPerson(id);
    const isNew = !people.some((other) => other.id === mine);
    const storage = createRoom(mine);
    try {
        if (isNew) {
            furnish(mine, false);
            // Until now they had the same look as the first person, whose room was theirs too.
            ENTRIES.forEach((key) => {
                const entry = room.getItem(key);
                if (entry !== null) storage.setItem(key, entry);
            });
        }
        const profile = parse<StoredProfile>(storage.getItem('profile'));
        if (profile === null) throw new Error('A room without a profile');
        const [recent, others] = splitLibrary(joinTitles(readLibrary(storage), titles) as Library);
        const settings = isNew ? pick(parse<StoredProfile>(room.getItem('profile'))?.inactiveSettings?.[id], SETTINGS) : {};
        putAll(storage, [
            ['library_recent', recent],
            ['library', others],
            ['profile', JSON.stringify({ ...profile, addons: joinAddons(profile.addons, addons), settings: { ...profile.settings, ...settings } })],
        ]);
        if (isNew) setPeople([...people, { id: mine, name, avatar, gravatarHash, canManageAddons, pin }]);
        // Whoever closed theirs since the last time finds it closed here too.
        else if (pin !== null) setPeople(people.map((person) => person.id === mine && !person.pin ? { ...person, pin } : person));
    } catch (error) {
        if (isNew) storage.clear();
        throw error;
    }
};

// Where they stopped here, the sources that they took and their picture are only extras: the library is there without them.
const bringExtras = ({ id }: Other) => {
    const storage = createRoom(toPerson(id));
    room.keys().filter((key) => key.startsWith(`${PLACES}${id}:`)).forEach((key) => {
        const target = key.replace(`${PLACES}${id}:`, `${PLACES}guest:`);
        storage.setItem(target, restorePlaces(storage.getItem(target), room.getItem(key) ?? '{}'));
        room.removeItem(key);
    });
    const choices = room.getItem(getSeriesKey(id));
    if (choices !== null) {
        storage.setItem(getSeriesKey(null), joinSeriesSources(storage.getItem(getSeriesKey(null)), choices));
        room.removeItem(getSeriesKey(id));
    }
    noteOwner({ owner: id, to: toPerson(id) });
    const picture = room.getItem(PICTURE + id);
    if (picture === null) return;
    // There may be no room for it twice.
    room.removeItem(PICTURE + id);
    try {
        storage.setItem(PICTURE + toPerson(id), picture);
    } catch (error) {
        room.setItem(PICTURE + id, picture);
        throw error;
    }
};

const isThere = (work: () => void) => {
    try {
        work();
        return true;
    } catch (error) {
        console.error('Moving', 'Not all of a profile came along', error);
        return false;
    }
};

const bringOthers = (others: Other[], own: Own): Arrived => {
    // What it says is about the first person, whoever brings an account.
    const isKept = PERSON !== null || Object.keys(own).length === 0 || isThere(() => setOwn(own));
    const arrived: Arrived = { came: [], left: [], lost: [], isOpen: !isKept && Boolean(own.pin) };
    others.forEach((other) => {
        if (!isThere(() => bring(other))) {
            arrived.left.push(other.name);
            return;
        }
        isThere(() => bringExtras(other));
        arrived.came.push(other.name);
        arrived.lost.push(other.lost);
    });
    return arrived;
};

// How many more people this device has room for, when these come.
const countNew = (ids: string[]) => ids.filter((id) => !getPeople().people.some((person) => person.id === toPerson(id))).length;

export { bringOthers, countNew };
