// Copyright (C) 2026 The Noir Authors

/* global beforeEach, describe, expect, it, jest */

const loadSource = require('./loadSource');

// What the page has outside of a test.
const storage = new Map();
const waiting = new Map();
let failsAt = null;
global.window = { addEventListener: () => undefined };
global.sessionStorage = { getItem: (key) => waiting.get(key) ?? null, setItem: (key, value) => waiting.set(key, value), removeItem: (key) => waiting.delete(key) };
global.localStorage = new Proxy({
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => {
        if (key === failsAt) {
            failsAt = null;
            throw new Error('QuotaExceededError');
        }
        storage.set(key, value);
    },
    removeItem: (key) => { storage.delete(key); },
}, {
    ownKeys: () => [...storage.keys()],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
});

const { LIBRARY_TO_RESTORE, finishStart, isUnsure, prepareStart, readLibrary, readSettings, refuseStart, takeRestoreFailure, undoChanges } = loadSource('src/common/OnDevice/onDevice.ts');
// What a page that is new knows.
const openPage = () => loadSource('src/common/OnDevice/onDevice.ts', {});

const title = (id, day, change) => ({ _id: id, _mtime: `2026-12-${String(day).padStart(2, '0')}T10:00:00Z`, name: id, type: 'movie', removed: false, temp: false, state: { timeOffset: 5 }, ...change });
const place = (updated) => ({ time: 1000, duration: 5000, credits: null, updated, link: '#/player/a', label: null, watched: false, reached: 0 });
const put = (key, value) => storage.set(key, typeof value === 'string' ? value : JSON.stringify(value));
const get = (key) => JSON.parse(storage.get(key) ?? 'null');

// Somebody goes on with what is here, and brings nothing from the account.
const leave = (person = null) => waiting.set('moving-request', JSON.stringify({ person, titles: {}, addons: [], here: { addons: [], settings: {} }, others: [], own: {}, starts: 0, refused: 0 }));

const signIn = () => {
    put('profile', { auth: { key: 'SECRET-1', user: { _id: 'me', email: 'a@example.com' } }, masterKey: 'SECRET-2', addons: [{ transportUrl: 'https://example.com/manifest.json' }], addonsLocked: true, settings: { interfaceLanguage: 'ara' } });
    put('library', { uid: 'me', items: { old: title('old', 10), both: title('both', 11) } });
    put('library_recent', { uid: 'me', items: { new: title('new', 20), both: title('both', 21) } });
    put('streams', { uid: 'me', items: [1] });
    put('search_history', { uid: 'somebody', items: { a: 1 } });
    put('watch-progress:me:tt1', { 1: place(20), 2: place(5) });
    put('watch-progress:guest:tt1', { 2: place(9), 3: place(1) });
    put('watch-progress:other:tt1', { 1: place(1) });
    put('custom-avatar:me', 'data:image/webp;base64,AAAA');
    put('custom-interface', '{"layout":"dock"}');
};

beforeEach(() => {
    undoChanges();
    storage.clear();
    waiting.clear();
    failsAt = null;
});

describe('going on without the account', () => {
    it('keeps everything of the account on the device', () => {
        signIn();
        leave();
        prepareStart();
        finishStart();

        expect(get('profile')).toEqual({ auth: null, addons: [{ transportUrl: 'https://example.com/manifest.json' }], addonsLocked: false, settings: { interfaceLanguage: 'ara' } });
        expect([...storage.values()].join()).not.toMatch(/SECRET/);
        expect(get('library')).toEqual({ uid: null, items: { old: title('old', 10), both: title('both', 11) } });
        expect(get('library_recent').uid).toBe(null);
        expect(get('streams')).toEqual({ uid: null, items: [1] });
        expect(readLibrary()).toEqual({ old: title('old', 10), both: title('both', 21), new: title('new', 20) });
        expect(storage.get('custom-avatar:guest')).toBe('data:image/webp;base64,AAAA');
        expect(storage.has('custom-avatar:me')).toBe(false);
        expect(waiting.has('moving-request')).toBe(false);
    });

    it('joins the places with those of a guest, and leaves other people alone', () => {
        signIn();
        leave();
        prepareStart();

        const places = get('watch-progress:guest:tt1');
        expect([places[1].updated, places[2].updated, places[3].updated]).toEqual([20, 9, 1]);
        expect(storage.has('watch-progress:me:tt1')).toBe(false);
        expect(get('watch-progress:other:tt1')[1].updated).toBe(1);
        expect(get('search_history').uid).toBe('somebody');
        expect(storage.get('custom-interface')).toBe('{"layout":"dock"}');
    });

    it('waits until somebody asks for it', () => {
        signIn();
        const before = new Map(storage);
        prepareStart();
        expect(storage).toEqual(before);
        expect(undoChanges()).toBe(false);
    });

    it('does nothing for a guest', () => {
        put('profile', { auth: null, addons: [], settings: {} });
        leave();
        prepareStart();
        expect(get('profile')).toEqual({ auth: null, addons: [], settings: {} });
        finishStart();
        expect(waiting.has('moving-request')).toBe(false);
    });

    it('puts everything back when one part fails', () => {
        for (const key of ['library_recent', 'watch-progress:guest:tt1', 'custom-avatar:guest', 'profile']) {
            storage.clear();
            signIn();
            const before = new Map(storage);
            leave();
            failsAt = key;
            prepareStart();
            expect(Object.fromEntries(storage)).toEqual(Object.fromEntries(before));
        }
    });

    it('puts everything back when the core cannot read it', () => {
        signIn();
        const before = new Map(storage);
        leave();
        prepareStart();
        expect(undoChanges()).toBe(true);
        expect(Object.fromEntries(storage)).toEqual(Object.fromEntries(before));
        expect(undoChanges()).toBe(false);
    });

    it('goes back from a start that ended in the middle, in the room of whoever was here, before anybody reads', () => {
        const people = { selected: 'lena', closed: false, people: [{ id: 'lena', name: 'Lena', avatar: null, gravatarHash: null, canManageAddons: true, pin: null }], own: {} };
        signIn();
        put('people', people);
        for (const key of ['profile', 'library', 'library_recent']) put(`person:lena:${key}`, get(key));
        const before = new Map(storage);
        leave('lena');
        const hers = openPage();
        hers.prepareStart();
        expect(get('person:lena:profile').auth).toBe(null);
        expect(hers.isUnsure()).toBe(true);
        // The picture has the name of the account, and that one is still signed in here.
        expect(storage.get('custom-avatar:me')).toBe('data:image/webp;base64,AAAA');
        expect(storage.has('custom-avatar:guest')).toBe(false);

        // Next time the first person opens the app.
        waiting.clear();
        before.set('people', JSON.stringify({ ...people, selected: null }));
        storage.set('people', before.get('people'));
        const next = openPage();
        // The others hear of everybody here.
        expect(next.isUnsure()).toBe(true);
        next.undoLeftovers();
        expect(Object.fromEntries(storage)).toEqual(Object.fromEntries(before));
        expect(next.isUnsure()).toBe(false);
    });

    it('brings every title back, whatever it is called', () => {
        const names = ['__proto__', 'constructor', 'a'];
        const items = Object.fromEntries(names.map((name) => [name, title(name, 1)]));
        put('profile', { auth: null, addons: [], settings: {} });
        put('library', { uid: null, items });
        put(LIBRARY_TO_RESTORE, Object.fromEntries(names.map((name) => [name, title(name, 9)])));
        prepareStart();
        const next = openPage();
        next.undoLeftovers();
        expect(Object.entries(get('library').items).sort()).toEqual(Object.entries(items).sort());
    });

    it('does not take a few titles for a library that nobody can read', () => {
        signIn();
        leave();
        prepareStart();
        put('library', '{"uid":null,"items":{"old');
        const next = openPage();
        next.undoLeftovers();
        expect(storage.get('library')).toBe('{"uid":null,"items":{"old');
        expect(get('library_recent').uid).toBe('me');
        expect(next.isUnsure()).toBe(false);
    });

    it('needs no room for a second library to go back', () => {
        signIn();
        const items = Object.fromEntries(Array.from({ length: 300 }, (_, index) => [`tt${index}`, title(`tt${index}`, 1)]));
        put('library', { uid: 'me', items });
        const before = new Map(storage);
        leave();
        prepareStart();
        expect(get('library').uid).toBe(null);
        expect(storage.get('before-this-start').length).toBeLessThan(storage.get('library').length / 10);
        // Once more, for one that ended while it went back.
        const record = storage.get('before-this-start');
        undoChanges();
        put('before-this-start', record);
        expect(openPage().undoChanges()).toBe(true);
        expect(Object.fromEntries(storage)).toEqual(Object.fromEntries(before));
    });
});

describe('restoring the library', () => {
    it('keeps the newer one of every title', () => {
        put('profile', { auth: null, addons: [], settings: {} });
        put('library_recent', { uid: null, items: { a: title('a', 20), b: title('b', 10) } });
        put(LIBRARY_TO_RESTORE, { a: title('a', 15), b: title('b', 12), c: title('c', 1) });
        prepareStart();

        expect(readLibrary()).toEqual({ a: title('a', 20), b: title('b', 12), c: title('c', 1) });
        expect(isUnsure()).toBe(true);
        finishStart();
        expect(isUnsure()).toBe(false);
        expect([...storage.keys()].sort()).toEqual(['library_recent', 'profile']);
        expect(takeRestoreFailure()).toBe(null);
    });

    it('takes the same one as the core when a title is in both parts', () => {
        const [bigger, smaller] = [1, 2].map((timeOffset) => title('a', 20, { state: { timeOffset } }));
        put('library', { uid: null, items: { a: bigger } });
        put('library_recent', { uid: null, items: { a: smaller } });
        expect(readLibrary()).toEqual({ a: smaller });
        const newer = title('a', 21, { state: { timeOffset: 1 } });
        put('library', { uid: null, items: { a: newer } });
        expect(readLibrary()).toEqual({ a: newer });
    });

    it('loses no marks of a series, whichever is newer', () => {
        const series = (day, state) => ({ a: title('a', day, { state: { timeOffset: 5, ...state } }) });
        const [one, other] = ['tt1:1:1:1:eJxjBAAAAgAC', 'tt1:1:2:2:eJxjAgAAAwAD'];
        const restore = (here, saved) => {
            storage.clear();
            put('profile', { auth: null, addons: [], settings: {} });
            put('library_recent', { uid: null, items: here });
            put(LIBRARY_TO_RESTORE, saved);
            prepareStart();
            finishStart();
            return readLibrary().a;
        };
        expect(restore(series(1, { watched: one }), series(9, { watched: other, timeOffset: 7 })).state).toEqual({ timeOffset: 7, watched: other, otherMarks: [one] });
        expect(restore(series(9, { watched: one }), series(1, { watched: other, timeOffset: 7 })).state).toEqual({ timeOffset: 5, watched: one, otherMarks: [other] });
        // The backup has no poster with a key in its address.
        const own = { ...series(1).a, poster: 'https://api.example.com/key/a.jpg' };
        expect(restore({ a: own }, { a: { ...series(9).a, poster: null } }).poster).toBe(own.poster);
        expect(restore(series(1), { a: { ...series(9).a, poster: 'https://images.metahub.space/a' } }).poster).toBe('https://images.metahub.space/a');
        // Nothing new in it.
        expect(restore(series(9, { watched: one }), series(1, { watched: one }))).toEqual(series(9, { watched: one }).a);
        expect(restore(series(9, { watched: one }), series(1))).toEqual(series(9, { watched: one }).a);
    });

    it('waits for the next start when the app was closed in the middle of this one', () => {
        put('profile', { auth: null, addons: [], settings: {} });
        put(LIBRARY_TO_RESTORE, { a: title('a', 15) });
        prepareStart();
        const next = openPage();
        next.undoLeftovers();
        expect(next.readLibrary()).toEqual({});
        next.prepareStart();
        next.finishStart();
        expect(next.readLibrary()).toEqual({ a: title('a', 15) });
        expect(next.takeRestoreFailure()).toBe(null);
    });

    it('says so when it did not work, and leaves the library as it was', () => {
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        const profile = { auth: null, addons: [], settings: {} };
        const library = { uid: null, items: { a: title('a', 3) } };
        const refuse = () => {
            prepareStart();
            expect(refuseStart()).toBe(true);
        };
        const fail = (key) => () => { failsAt = key; };
        const close = () => [1, 2, 3, 4].forEach(prepareStart);
        for (const happen of [refuse, close, fail('before-this-start'), fail('library_recent')]) {
            storage.clear();
            put('profile', profile);
            put('library', library);
            put(LIBRARY_TO_RESTORE, { b: title('b', 15) });
            happen();
            prepareStart();
            finishStart();
            expect(readLibrary()).toEqual(library.items);
            expect([takeRestoreFailure(), takeRestoreFailure()]).toEqual(['gave-up', null]);
            expect([...storage.keys()].sort()).toEqual(['library', 'profile']);
        }
        jest.restoreAllMocks();
    });

    it('leaves the library of an account alone, and says so', () => {
        signIn();
        const before = new Map(storage);
        put(LIBRARY_TO_RESTORE, { a: title('a', 15) });
        prepareStart();
        finishStart();
        expect([takeRestoreFailure(), takeRestoreFailure()]).toEqual(['of-account', null]);
        expect(Object.fromEntries(storage)).toEqual(Object.fromEntries(before));
    });

    it('drops what is not a title', () => {
        put(LIBRARY_TO_RESTORE, { a: null, b: { _id: 'b' }, c: title('c', 1, { _mtime: 'yesterday' }), d: title('d', 1, { state: 5 }), e: title('e', 1) });
        prepareStart();
        expect(Object.keys(readLibrary())).toEqual(['e']);
    });

    it('goes on with damaged entries', () => {
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        for (const text of ['not json', '5', 'null', '[]']) {
            put('profile', text);
            put('library', text);
            put(LIBRARY_TO_RESTORE, text);
            prepareStart();
            finishStart();
            expect(readLibrary()).toEqual({});
            expect(readSettings()).toEqual({});
            expect(storage.has(LIBRARY_TO_RESTORE)).toBe(false);
        }
        jest.restoreAllMocks();
    });
});
