// Copyright (C) 2026 The Noir Authors

import { DEVICE } from '../Sync/records';
import { noteRemoved } from '../Sync/removed';
import { createPin, isPin, type Pin } from './pin';
import { PEOPLE, PERSON, createRoom, room } from './room';

// Somebody who uses this device, next to its first person. No account is needed, and no server knows about them.
export type Person = {
    id: string,
    name: string,
    // The number of the cassette.
    avatar: number | null,
    gravatarHash: string | null,
    canManageAddons: boolean,
    pin: Pin | null,
};

// What the first person changed about themselves here. An account with profiles of its own keeps that for them.
export type Own = Partial<Pick<Person, 'name' | 'avatar' | 'gravatarHash' | 'pin'>>;

// The first person as the others see them: the account of the first room is closed while somebody else is here.
type First = {
    profiles: UserProfile[],
    // Then the account knows the PINs, and only the first room can ask it.
    byAccount: boolean,
    // How long a room stays open, as the first person set it for everybody. Null is for ever.
    lockTimeout: number | null,
};

export type People = {
    selected: string | null,
    // This room was chosen from another one, and nobody has shown yet that it is theirs. Opening the app again changes nothing in that.
    closed: boolean,
    people: Person[],
    own: Own,
    first: First,
};

type New = Omit<Person, 'id' | 'pin'> & {
    pin: string,
    // With the add-ons of whoever makes the profile, or only with those that everybody starts with.
    cloneAddons: boolean,
};

type Changes = Partial<Omit<Person, 'id' | 'pin'>> & {
    // An empty one takes it away.
    pin?: string,
};

type Addon = {
    flags?: { official?: boolean, protected?: boolean },
};

// How somebody came in: they already showed who they are, or this profile of the account still has to be opened.
type Arrival = { opened: true } | { wanted: string };

const MAX_PEOPLE = 8;
const ARRIVAL = 'person-arrival';
const NOBODY: People = { selected: null, closed: false, people: [], own: {}, first: { profiles: [], byAccount: false, lockTimeout: 0 } };

const isPerson = (value: Partial<Person> | null): value is Person => typeof value?.id === 'string' && typeof value.name === 'string';

const cleanPerson = ({ id, name, avatar, gravatarHash, canManageAddons, pin }: Person): Person => ({
    id,
    name,
    avatar: typeof avatar === 'number' ? avatar : null,
    gravatarHash: typeof gravatarHash === 'string' ? gravatarHash : null,
    canManageAddons: canManageAddons !== false,
    pin: typeof pin?.salt === 'string' && typeof pin.hash === 'string' ? pin : null,
});

const read = (): People => {
    try {
        const { selected, closed, people, own, first } = JSON.parse(localStorage.getItem(PEOPLE) ?? '{}');
        return {
            selected: typeof selected === 'string' ? selected : null,
            closed: closed === true,
            people: Array.isArray(people) ? people.filter(isPerson).map(cleanPerson) : [],
            own: own ?? {},
            first: Array.isArray(first?.profiles) ? {
                profiles: first.profiles,
                byAccount: first.byAccount === true,
                lockTimeout: first.lockTimeout === null || typeof first.lockTimeout === 'number' ? first.lockTimeout : 0,
            } : NOBODY.first,
        };
    } catch (_e) {
        return NOBODY;
    }
};

const takeArrival = (): Arrival | null => {
    try {
        const saved = JSON.parse(sessionStorage.getItem(ARRIVAL) ?? 'null');
        sessionStorage.removeItem(ARRIVAL);
        if (saved === null) return null;
        // It opens the room that it was written for, and no other one.
        const { person = null, ...arrival } = saved;
        return person === PERSON ? arrival : null;
    } catch (_e) {
        return null;
    }
};

let state = read();
let arrival = takeArrival();
const getArrival = () => arrival;
// Once a room is locked again, only its PIN opens it.
const endArrival = () => {
    arrival = null;
};
const listeners = new Set<() => void>();

// Only the first list of this page opens them. A later one is there because the app was locked again.
let wanted = arrival !== null && 'wanted' in arrival ? arrival.wanted : null;
const takeWanted = () => {
    const id = wanted;
    wanted = null;
    return id;
};

const getPeople = () => state;

const subscribeToPeople = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const save = (changes: Partial<People>) => {
    const next = { ...state, ...changes };
    localStorage.setItem(PEOPLE, JSON.stringify(next));
    state = next;
    listeners.forEach((listener) => listener());
};

// The settings of whoever makes the profile come along, so the new person starts in the same language.
const furnish = (id: string, cloneAddons: boolean) => {
    const profile = JSON.parse(room.getItem('profile') ?? 'null');
    const schema = room.getItem('schema_version');
    if (profile === null || schema === null) return;

    const { masterKey: _masterKey, ...others } = profile;
    const addons: Addon[] = profile.addons ?? [];
    const own = createRoom(id);
    own.setItem('schema_version', schema);
    own.setItem('profile', JSON.stringify({
        ...others,
        auth: null,
        addons: cloneAddons ? addons : addons.filter(({ flags }) => flags?.official || flags?.protected),
        addonsLocked: false,
        settings: { ...profile.settings, profileLockLastActivity: null },
    }));
};

// Throws when the storage has no room for one more, and leaves nothing behind then.
const addPerson = async ({ pin, cloneAddons, ...person }: New): Promise<string> => {
    const id = crypto.randomUUID();
    const saved = pin !== '' ? await createPin(pin) : null;
    try {
        furnish(id, cloneAddons);
        save({ people: [...state.people, { ...person, id, pin: saved }] });
    } catch (error) {
        createRoom(id).clear();
        throw error;
    }
    return id;
};

// Without an id it is about the first person.
const changePerson = async (id: string | null, { pin, ...changes }: Changes) => {
    const all = pin === undefined ? changes : { ...changes, pin: pin !== '' ? await createPin(pin) : null };
    if (id === null) save({ own: { ...state.own, ...all } });
    else save({ people: state.people.map((person) => person.id === id ? { ...person, ...all } : person) });
};

const removePerson = (id: string) => {
    save({ people: state.people.filter((person) => person.id !== id) });
    createRoom(id).clear();
    noteRemoved([DEVICE, 'person', id]);
};

const setPeople = (people: Person[]) => save({ people });

const setOwn = (own: Own) => save({ own: { ...state.own, ...own } });

const rememberFirst = (first: First) => {
    if (PERSON !== null || JSON.stringify(first) === JSON.stringify(state.first)) return;
    try {
        save({ first });
    } catch (error) {
        // A full storage. Another person sees the picture and the name of before, and nothing else depends on it.
        console.error('People', error);
    }
};

// Nothing of one person stays in the page that the next one sees.
const goTo = (selected: string | null, arrival: Arrival) => {
    save({ selected, closed: 'wanted' in arrival });
    sessionStorage.setItem(ARRIVAL, JSON.stringify({ ...arrival, person: selected }));
    history.replaceState(null, '', '#/');
    location.reload();
};

// The page is loaded again for whoever sits in front of it, so nobody is asked who is there.
const stayHere = () => {
    try {
        sessionStorage.setItem(ARRIVAL, JSON.stringify({ opened: true, person: PERSON }));
    } catch (_e) {
        // Then they are asked.
    }
};

const openRoom = () => {
    if (!state.closed) return;
    try {
        save({ closed: false });
    } catch (error) {
        // They are asked for the PIN once more after the next start.
        console.error('People', error);
    }
};

const isRightPin = async (saved: Pin | null | undefined, pin: string) => !saved || await isPin(pin, saved);

export { MAX_PEOPLE, addPerson, changePerson, endArrival, getArrival, getPeople, goTo, cleanPerson, furnish, isPerson, isRightPin, openRoom, rememberFirst, removePerson, setOwn, setPeople, stayHere, subscribeToPeople, takeWanted };
