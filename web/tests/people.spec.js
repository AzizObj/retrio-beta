// Copyright (C) 2026 The Noir Authors

/* global beforeEach, describe, expect, it, jest */

const loadSource = require('./loadSource');

const createStorage = (saved = {}) => {
    const storage = Object.create({
        getItem(key) { return Object.prototype.hasOwnProperty.call(this, key) ? this[key] : null; },
        setItem(key, value) { this[key] = String(value); },
        removeItem(key) { delete this[key]; },
    });
    return Object.assign(storage, saved);
};

const PROFILE = {
    auth: { key: 'secret', user: { _id: 'me' } },
    masterKey: 'secret',
    addons: [
        { transportUrl: 'https://one', flags: { official: true, protected: true } },
        { transportUrl: 'https://two?key=1', flags: { official: false, protected: false } },
    ],
    addonsLocked: true,
    settings: { interfaceLanguage: 'ar-AR', profileLockLastActivity: '2026-12-26T00:00:00Z' },
};

const NEW = { name: 'Sara', avatar: 3, gravatarHash: null, canManageAddons: true, cloneAddons: true, pin: '' };

const open = (saved, arrival) => {
    global.localStorage = createStorage(saved);
    global.sessionStorage = createStorage(arrival !== undefined ? { 'person-arrival': JSON.stringify(arrival) } : {});
    global.location = { reload: jest.fn() };
    global.history = { replaceState: jest.fn() };
    return loadSource('src/common/People/index.ts', { './usePeople': {} });
};

const getPeople = () => JSON.parse(localStorage.getItem('people'));

const keys = () => Object.keys(localStorage).sort();

describe('the rooms of the people of this device', () => {
    beforeEach(() => {
        global.crypto ??= require('crypto').webcrypto;
    });

    it('leaves everything of the first person where it always was', () => {
        const { PERSON, room } = open({ 'custom-themes': 'a' });
        expect(PERSON).toBe(null);
        expect(room.getItem('custom-themes')).toBe('a');
        room.setItem('profile', 'b');
        expect(keys()).toEqual(['custom-themes', 'profile']);
    });

    it('gives another person their own place, and what is shared from the device', () => {
        const people = JSON.stringify({ selected: 'x', people: [{ id: 'x', name: 'Sara' }] });
        const { room } = open({ people, 'custom-themes': 'mine', 'mdblist-key': 'key', 'custom-avatar:me': 'picture', 'person:x:custom-themes': 'hers', 'person:y:library': 'his' });
        expect(room.getItem('custom-themes')).toBe('hers');
        expect(room.getItem('library')).toBe(null);
        expect(room.getItem('mdblist-key')).toBe('key');
        expect(room.keys().sort()).toEqual(['custom-avatar:me', 'custom-themes', 'mdblist-key']);
    });

    it('never shows the rooms of the others to the first person, and clears only their own', () => {
        const { room } = open({ people: '{}', library: '1', subtitleDelays: '2', 'person:y:library': 'his' });
        expect(room.keys().sort()).toEqual(['library', 'subtitleDelays']);
        room.clear();
        expect(keys()).toEqual(['people', 'person:y:library', 'subtitleDelays']);
    });

    it('starts as the first person when the list is damaged', () => {
        expect(open({ people: '{"selected":' }).PERSON).toBe(null);
    });

    it('starts as the first person when the chosen one is gone', () => {
        expect(open({ people: JSON.stringify({ selected: 'gone', people: [] }) }).PERSON).toBe(null);
    });
});

describe('a new person', () => {
    it('gets the settings and the add-ons, and never the account', async () => {
        const { addPerson } = open({ profile: JSON.stringify(PROFILE), schema_version: '9' });
        const id = await addPerson(NEW);
        const made = JSON.parse(localStorage.getItem(`person:${id}:profile`));
        expect(made).toEqual({ auth: null, addons: PROFILE.addons, addonsLocked: false, settings: { interfaceLanguage: 'ar-AR', profileLockLastActivity: null } });
        expect(localStorage.getItem(`person:${id}:schema_version`)).toBe('9');
        expect(getPeople().people).toEqual([{ id, name: 'Sara', avatar: 3, gravatarHash: null, canManageAddons: true, pin: null }]);
        expect(JSON.stringify(localStorage).match(/secret/g)).toHaveLength(2);
    });

    it('can start with the first add-ons alone', async () => {
        const { addPerson } = open({ profile: JSON.stringify(PROFILE), schema_version: '9' });
        const id = await addPerson({ ...NEW, cloneAddons: false });
        expect(JSON.parse(localStorage.getItem(`person:${id}:profile`)).addons).toEqual([PROFILE.addons[0]]);
    });

    it('leaves nothing behind when the storage is full', async () => {
        const { addPerson } = open({ profile: JSON.stringify(PROFILE), schema_version: '9' });
        const setItem = localStorage.setItem;
        Object.getPrototypeOf(localStorage).setItem = function (key, value) {
            if (key === 'people') throw new Error('QuotaExceededError');
            setItem.call(this, key, value);
        };
        await expect(addPerson(NEW)).rejects.toThrow('QuotaExceededError');
        expect(keys()).toEqual(['profile', 'schema_version']);
    });
});

describe('a PIN', () => {
    it('opens only with the right numbers, and is not kept as it is', async () => {
        const { addPerson, changePerson, isRightPin } = open({});
        const id = await addPerson({ ...NEW, pin: '4821' });
        const { pin } = getPeople().people[0];
        expect(localStorage.getItem('people')).not.toContain('4821');
        expect(await isRightPin(pin, '4821')).toBe(true);
        expect(await isRightPin(pin, '4822')).toBe(false);
        expect(await isRightPin(pin, '')).toBe(false);
        await changePerson(id, { name: 'Sarah', pin: '' });
        expect(getPeople().people[0]).toMatchObject({ name: 'Sarah', pin: null });
        expect(await isRightPin(null, '')).toBe(true);
    });

    it('of the first person is kept without touching the others', async () => {
        const { changePerson } = open({ people: JSON.stringify({ selected: null, people: [{ id: 'x', name: 'Sara' }] }) });
        await changePerson(null, { name: 'Aziz', pin: '1111' });
        expect(getPeople().own).toMatchObject({ name: 'Aziz' });
        expect(getPeople().own.pin.hash).toHaveLength(64);
        expect(getPeople().people[0].name).toBe('Sara');
    });
});

describe('going from one person to another', () => {
    it('chooses the room and opens the page again', () => {
        const { goTo } = open({ people: JSON.stringify({ selected: null, people: [{ id: 'x', name: 'Sara' }] }) });
        goTo('x', { opened: true });
        expect(getPeople().selected).toBe('x');
        expect(sessionStorage.getItem('person-arrival')).toBe('{"opened":true,"person":"x"}');
        expect(location.reload).toHaveBeenCalledTimes(1);
    });

    it('keeps a room closed until its person has shown who they are, also when the app is opened again', () => {
        const lab = { people: JSON.stringify({ selected: 'x', people: [{ id: 'x', name: 'Sara' }] }) };
        open(lab).goTo(null, { wanted: 'me' });
        expect(getPeople()).toMatchObject({ selected: null, closed: true });
        const people = localStorage.getItem('people');
        open({ people }).openRoom();
        expect(getPeople().closed).toBe(false);
        open(lab).goTo(null, { opened: true });
        expect(getPeople().closed).toBe(false);
    });

    it('opens a profile of the account once', () => {
        const { getArrival, takeWanted } = open({}, { wanted: 'friend', person: null });
        expect(getArrival()).toEqual({ wanted: 'friend' });
        expect(sessionStorage.getItem('person-arrival')).toBe(null);
        expect(takeWanted()).toBe('friend');
        expect(takeWanted()).toBe(null);
    });

    it('opens no other room than the one it was meant for', () => {
        const people = JSON.stringify({ selected: null, people: [{ id: 'x', name: 'Sara' }], own: { pin: { salt: 's', hash: 'h' } } });
        expect(open({ people }, { opened: true, person: 'x' }).getArrival()).toBe(null);
        expect(open({ people }, { opened: true, person: null }).getArrival()).toEqual({ opened: true });
    });

    it('is over when the room is locked again', () => {
        const { getArrival, endArrival } = open({}, { opened: true, person: null });
        expect(getArrival()).toEqual({ opened: true });
        endArrival();
        expect(getArrival()).toBe(null);
    });

    it('forgets the first person of a room that is not theirs', () => {
        const { rememberFirst } = open({ people: JSON.stringify({ selected: 'x', people: [{ id: 'x', name: 'Sara' }] }) });
        rememberFirst({ profiles: [{ _id: 'wrong' }], byAccount: true });
        expect(getPeople().first).toBe(undefined);
    });

    it('takes everything of a removed person away', () => {
        const { removePerson } = open({ people: JSON.stringify({ selected: null, people: [{ id: 'x', name: 'Sara' }] }), 'person:x:library': '1', 'person:xy:library': '2', library: '3' });
        removePerson('x');
        expect(keys()).toEqual(['library', 'people', 'person:xy:library']);
        expect(getPeople().people).toEqual([]);
    });
});
