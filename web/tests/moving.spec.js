// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, it, jest */

const zlib = require('zlib');
const loadSource = require('./loadSource');

// What the page has outside of a test.
const createStorage = () => {
    const values = new Map();
    const limit = { failsAt: null };
    const storage = new Proxy({
        getItem: (key) => values.has(key) ? values.get(key) : null,
        setItem: (key, value) => {
            if (key === limit.failsAt) {
                limit.failsAt = null;
                throw new Error('QuotaExceededError');
            }
            values.set(key, value);
        },
        removeItem: (key) => { values.delete(key); },
    }, {
        ownKeys: () => [...values.keys()],
        getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    });
    return [storage, values, limit];
};
const [localStorage, stored, local] = createStorage();
const [sessionStorage, waiting, session] = createStorage();
global.localStorage = localStorage;
global.sessionStorage = sessionStorage;
global.window = { addEventListener: () => undefined, location: { reload: () => undefined } };

const { visitAccount: visit, visitOwnAccount } = loadSource('src/common/Moving/account.ts');
const { choose, countTitles, isOwn, joinAddons, joinTitles } = loadSource('src/common/Moving/choose.ts');
const { joinEpisodes, nameEpisodes: nameAll } = loadSource('src/common/Moving/episodes.ts');
const nameEpisodes = async (library, signal = new AbortController().signal) => (await nameAll(library, signal)).titles;
const { cleanMarks } = loadSource('src/common/Moving/marks.ts');
const visitAccount = async (signIn) => (await visit(signIn, false)).found;
const { findMissing, startMoving, takeResult } = loadSource('src/common/Moving/request.ts');
const { setPeople } = loadSource('src/common/People/people.ts');
const { finishStart, prepareStart, readLibrary, refuseStart, undoChanges } = loadSource('src/common/OnDevice/onDevice.ts');

// As the core writes them: a bit for every episode, beginning with the lowest one.
const pack = (bytes) => zlib.deflateSync(Buffer.from(bytes)).toString('base64');
const marksOf = (last, places) => {
    const bytes = new Array(Math.floor(Math.max(0, ...places) / 8) + 1).fill(0);
    places.forEach((place) => { bytes[place >> 3] |= 1 << (place & 7); });
    return `${last}:${Math.max(0, ...places) + 1}:${pack(bytes)}`;
};
const readPlaces = (marks) => {
    const [, last, place, packed] = /^(.*):(\d+):([^:]+)$/.exec(marks);
    const places = [...zlib.inflateSync(Buffer.from(packed, 'base64'))].flatMap((byte, index) => [0, 1, 2, 3, 4, 5, 6, 7].filter((bit) => byte >> bit & 1).map((bit) => index * 8 + bit));
    return { last, place: Number(place), places };
};
const MARKS = marksOf('tt1:1:2', [0, 1]);

const chooseTitles = async (titles) => (await choose({ titles, addons: [], profiles: 0 })).titles;
const chooseAddons = async (addons) => (await choose({ titles: [], addons, profiles: 0 })).addons;
const countLost = async (found) => (await choose({ titles: [], addons: [], profiles: 0, ...found })).lost;
const NONE = { titles: 0, addons: 0, marks: 0 };
const title = (id, day, { state, ...change } = {}) => ({ _id: id, _mtime: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`, name: id, type: 'movie', removed: false, temp: false, ...change, state: { timeOffset: 0, timesWatched: 0, flaggedWatched: 0, watched: null, ...state } });
const addon = (id, { flags = {}, url } = {}) => ({ manifest: { id, name: id, version: '1.0.0', types: [], resources: [], catalogs: [] }, transportUrl: url ?? `https://${id}.example.com/manifest.json`, flags: { official: false, protected: false, ...flags } });
const cinemeta = addon('cinemeta', { flags: { official: true, protected: true } });
const put = (key, value) => stored.set(key, JSON.stringify(value));
const get = (key) => JSON.parse(stored.get(key) ?? 'null');

beforeEach(() => {
    undoChanges();
    setPeople([]);
    stored.clear();
    waiting.clear();
    local.failsAt = null;
    session.failsAt = null;
});

describe('asking an account', () => {
    let asked;
    let answers;
    beforeEach(() => {
        asked = [];
        answers = {
            login: { result: { authKey: 'KEY', user: {} } },
            authWithApple: { result: { authKey: 'KEY', user: {} } },
            datastoreGet: { result: [title('a', 1)] },
            addonCollectionGet: { result: { addons: [cinemeta] } },
            logout: { result: { success: true } },
        };
        global.fetch = jest.fn(async (url, { body }) => {
            const method = url.replace('https://api.strem.io/api/', '');
            asked.push([method, JSON.parse(body)]);
            await answers[method]?.wait;
            if (answers[method] === undefined) throw new TypeError('Failed to fetch');
            return { json: async () => answers[method] };
        });
    });
    afterEach(() => { delete global.fetch; });

    it('only reads, and gives its key back', async () => {
        const found = await visitAccount({ type: 'Login', email: 'a@example.com', password: 'secret' });
        expect(found).toEqual({ titles: [title('a', 1)], addons: [cinemeta], profiles: 0 });
        expect(asked.map(([method]) => method)).toEqual(['login', 'datastoreGet', 'addonCollectionGet', 'logout']);
        expect(asked[0][1]).toEqual({ type: 'Login', email: 'a@example.com', password: 'secret', facebook: false });
        expect(asked[1][1]).toEqual({ authKey: 'KEY', collection: 'libraryItem', ids: [], all: true });
    });

    it('does not sign anybody out who was signed in before', async () => {
        const { found, leave } = await visitOwnAccount('KEY', [{ id: 'a' }, { id: 'b' }]);
        await leave();
        expect(found.profiles).toBe(2);
        expect(asked.map(([method]) => method)).toEqual(['datastoreGet', 'addonCollectionGet']);
    });

    it('knows that an account has more than one library', async () => {
        for (const [user, profiles] of [[undefined, 0], [{ premiumPrefs: null }, 0], [{ premiumPrefs: { userProfiles: null } }, 0], [{ premiumPrefs: { userProfiles: { a: {}, b: {} } } }, 2]]) {
            answers.login = { result: { authKey: 'KEY', user } };
            const found = await visitAccount({ type: 'Login', email: 'a', password: 'b' });
            expect(found.profiles).toBe(profiles);
            expect((await choose(found)).source).toBe(profiles > 1 ? 'profile' : 'account');
        }
    });

    it('says why the account did not let it in', async () => {
        answers.login = { error: { code: 3, message: 'Wrong passphrase' } };
        await expect(visitAccount({ type: 'Login', email: 'a', password: 'b' })).rejects.toEqual({ type: 'API', code: 3, message: 'Wrong passphrase' });
        expect(asked.length).toBe(1);
    });

    it('never takes a missing part for an empty library', async () => {
        for (const [method, answer] of [['datastoreGet', undefined], ['datastoreGet', { result: {} }], ['datastoreGet', { result: null }], ['addonCollectionGet', undefined], ['addonCollectionGet', { result: {} }], ['addonCollectionGet', { error: { message: 'No' } }]]) {
            const before = answers[method];
            answers[method] = answer;
            await expect(visitAccount({ type: 'Apple', token: 't', sub: 's', email: 'e', name: 'n' })).rejects.toMatchObject({ message: expect.any(String) });
            expect(asked.at(-1)[0]).toBe('logout');
            answers[method] = before;
        }
    });

    it('tells what went wrong after it was let in from what somebody typed', async () => {
        answers.datastoreGet = { error: { code: 1, message: 'Session KEY does not exist' } };
        await expect(visitAccount({ type: 'Login', email: 'a', password: 'b' })).rejects.toMatchObject({ type: 'API', isReading: true });
        answers.login = { error: { code: 3, message: 'Wrong passphrase' } };
        await expect(visitAccount({ type: 'Login', email: 'a', password: 'b' })).rejects.not.toHaveProperty('isReading');
    });

    it('sends the password and the key nowhere else', async () => {
        await visitAccount({ type: 'Login', email: 'a', password: 'b' });
        expect(global.fetch.mock.calls.map(([, { redirect }]) => redirect)).toEqual(['error', 'error', 'error', 'error']);
    });

    it('has given its key back before anybody goes on', async () => {
        let answer;
        answers.logout = { result: { success: true }, wait: new Promise((resolve) => { answer = resolve; }) };
        const done = jest.fn();
        const visit = visitAccount({ type: 'Login', email: 'a', password: 'b' }).then(done);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(asked.at(-1)[0]).toBe('logout');
        expect(global.fetch.mock.calls.at(-1)[1].keepalive).toBe(true);
        expect(done).not.toHaveBeenCalled();
        answer();
        await visit;
        expect(done).toHaveBeenCalled();
    });

    it('tries twice to give its key back, and goes on without', async () => {
        const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        answers.logout = undefined;
        await expect(visitAccount({ type: 'Login', email: 'a', password: 'b' })).resolves.toMatchObject({ addons: [cinemeta] });
        expect(asked.filter(([method]) => method === 'logout').length).toBe(2);
        expect(error.mock.calls.flat().join()).not.toMatch(/KEY/);
        error.mockRestore();
    });
});

describe('choosing titles', () => {
    it('leaves out what was taken out of the library, unless it was watched', async () => {
        const titles = await chooseTitles([
            title('kept', 1),
            title('gone', 1, { removed: true }),
            title('gone-watched', 1, { removed: true, state: { timesWatched: 1 } }),
            title('gone-marks', 1, { removed: true, state: { watched: MARKS } }),
            title('only-started', 1, { removed: true, temp: true, state: { timeOffset: 5 } }),
        ]);
        expect(Object.keys(titles)).toEqual(['kept', 'gone-watched', 'gone-marks', 'only-started']);
        expect(countTitles(titles)).toEqual({ films: 1, series: 0, others: 0, started: 1, marks: 2 });
    });

    it('counts what will be seen', async () => {
        const titles = await chooseTitles([title('a', 1), title('b', 1, { type: 'series', state: { timeOffset: 9 } }), title('c', 1, { type: 'channel' })]);
        expect(countTitles(titles)).toEqual({ films: 1, series: 1, others: 1, started: 1, marks: 0 });
    });

    it('counts a film that was seen to its end and never put into the library', async () => {
        const titles = await chooseTitles([title('a', 1, { removed: true, temp: true, state: { timesWatched: 1 } })]);
        expect(countTitles(titles)).toEqual({ films: 0, series: 0, others: 0, started: 0, marks: 1 });
    });

    it('drops what is not a title, and tells how many', async () => {
        const titles = [null, 5, 'a', [], {}, { _id: 'a' }, { ...title('a', 1), _mtime: 'yesterday' }, { ...title('a', 1), type: undefined }];
        expect(await chooseTitles(titles)).toEqual({});
        expect(await countLost({ titles })).toEqual({ ...NONE, titles: 8 });
        // Nobody misses what they took out of their library.
        expect(await countLost({ titles: [title('gone', 1, { removed: true }), { ...title('gone', 1, { removed: true }), type: undefined }, title('kept', 1)] })).toEqual(NONE);
        // The core takes one without a name.
        expect(await chooseTitles([title('a', 1, { name: '' })])).toMatchObject({ a: { name: '' } });
    });

    it('takes a title for what it is, whatever it is called', async () => {
        const names = ['constructor', '__proto__', 'toString'];
        const titles = await chooseTitles(names.map((name) => title(name, 2)));
        expect(Object.keys(titles).sort()).toEqual([...names].sort());
        expect(Object.keys(joinTitles({}, titles)).sort()).toEqual([...names].sort());
        put('library', { uid: null, items: {} });
        stored.set('library', `{"uid":null,"items":{"constructor":${JSON.stringify(title('constructor', 1))},"ok":${JSON.stringify(title('ok', 1))}}}`);
        expect(Object.keys(readLibrary()).sort()).toEqual(['constructor', 'ok']);
        expect(findMissing({ titles: names, addons: [], lost: NONE }, {}, []).titles).toBe(3);
    });

    it('writes only what the core can read', async () => {
        const { odd } = await chooseTitles([{
            ...title('odd', 1), poster: 5, posterShape: 'round', _ctime: 'never', behaviorHints: null, removed: 'no', temp: undefined, more: 1,
            state: { lastWatched: '+275000-01-01T00:00:00.000Z', timeWatched: -4, timeOffset: 1.7, overallTimeWatched: 1e300, timesWatched: 1e12, flaggedWatched: true, duration: 'long', video_id: '', watched: 'tt1:x:y', noNotif: 1 },
        }]);
        expect(odd).toEqual({
            _id: 'odd', name: 'odd', type: 'movie', poster: null, posterShape: 'poster', removed: false, temp: false, _ctime: null, _mtime: '2026-12-01T10:00:00.000Z',
            state: { lastWatched: null, timeWatched: 0, timeOffset: 1, overallTimeWatched: Number.MAX_SAFE_INTEGER, timesWatched: 0xffffffff, flaggedWatched: 1, duration: 0, video_id: null, watched: null, noNotif: false },
            behaviorHints: { defaultVideoId: null, featuredVideoId: null, hasScheduledVideos: false },
        });
        expect(JSON.stringify(odd)).not.toMatch(/e\+/);
    });

    it('keeps the marks of a series', async () => {
        const { a } = await chooseTitles([title('a', 1, { state: { watched: MARKS } })]);
        expect(readPlaces(a.state.watched)).toEqual({ last: 'tt1:1:2', place: 2, places: [0, 1] });
    });

    it('brings a title without its marks when they are damaged, and says so', async () => {
        for (const watched of ['tt1:1:1:1:AAAA', 'tt1:1:2:2:abc', `${MARKS}!`, 'tt1:1:2:2:', 'tt1:1:2']) {
            const chosen = await choose({ titles: [title('a', 1, { state: { watched } })], addons: [], profiles: 0 });
            expect([watched, chosen.titles.a.state.watched]).toEqual([watched, null]);
            expect(chosen.lost).toEqual({ ...NONE, marks: 1 });
        }
        expect(await countLost({ titles: [title('a', 1, { state: { watched: '' } }), title('b', 1)] })).toEqual(NONE);
    });

    it('takes both when an account has the same title twice', async () => {
        const [one, other] = [marksOf('tt1:1:8', [7]), marksOf('tt1:1:2', [1])];
        const { a } = await chooseTitles([title('a', 1, { state: { watched: one } }), title('a', 2, { state: { watched: other } })]);
        expect([a.state.watched, ...a.state.otherMarks]).toEqual([other, one]);
    });

    it('says so when marks come only in part, or not at all', async () => {
        const packed = Buffer.from(pack(Array.from({ length: 40 }, (_, index) => index * 37 % 251)), 'base64');
        const cut = `tt1:1:320:320:${packed.subarray(0, 25).toString('base64')}`;
        const found = await choose({ titles: [title('a', 1, { state: { watched: cut } })], addons: [], profiles: 0 });
        expect(found.titles.a.state.watched).not.toBe(null);
        expect(found.lost).toEqual({ ...NONE, marks: 1 });
        // It was taken out of the library, and only its marks were left of it.
        expect(await countLost({ titles: [title('a', 1, { name: null, removed: true, state: { watched: MARKS } })] })).toEqual({ ...NONE, marks: 1 });
        // A series without any episode yet.
        expect(await countLost({ titles: [title('a', 1, { state: { watched: `undefined:1:${pack([])}` } })] })).toEqual(NONE);
    });

    it('keeps a title that one side has in the library, also when the other only played it', () => {
        const kept = (day) => title('a', day, { _ctime: '2025-01-01T00:00:00.000Z' });
        const played = (day) => title('a', day, { removed: true, temp: true, _ctime: '2026-12-01T00:00:00.000Z', state: { timeOffset: 9 } });
        const gone = (day) => title('a', day, { removed: true, state: { timesWatched: 1 } });
        for (const [here, found, removed, temp] of [
            [played(20), kept(10), false, false], [kept(10), played(20), false, false], [kept(20), played(10), false, false],
            [kept(10), gone(20), false, false], [gone(20), kept(10), false, false], [gone(20), played(10), true, true], [played(10), gone(20), true, true], [gone(1), gone(2), true, false],
        ]) {
            const { a } = joinTitles({ a: here }, { a: found });
            expect([a.removed, a.temp]).toEqual([removed, temp]);
            if (!removed) expect(a._ctime).toBe(kept(1)._ctime);
        }
        // The place is that of the newer one.
        expect(joinTitles({ a: played(20) }, { a: kept(10) }).a.state.timeOffset).toBe(9);
    });

    it('keeps its name and its poster when the newer one has none', () => {
        const here = title('a', 1, { name: 'The Film', poster: 'https://a.example/p.jpg' });
        const found = title('a', 2, { name: '', poster: null, removed: true, state: { timeOffset: 9 } });
        [[here, found], [found, here]].forEach(([one, other]) => expect(joinTitles({ a: one }, { a: other }).a).toMatchObject({ name: 'The Film', poster: 'https://a.example/p.jpg', removed: false }));
    });

    it('does not take an empty list of episodes for the marks of a title', async () => {
        const { titles: { a } } = await choose({ titles: [title('a', 1, { type: 'series', state: { watched: MARKS, watchedVideos: [] } })], addons: [], profiles: 1 });
        expect(a.state.watched).toBe(MARKS);
        expect(a.state.watchedVideos).toBeUndefined();
    });

    it('takes the newer one of two, and loses no marks', () => {
        const here = { a: title('a', 20), b: title('b', 5, { state: { timeOffset: 7 } }), c: title('c', 1) };
        const found = { a: title('a', 10, { state: { watched: MARKS, timesWatched: 3, timeOffset: 8 } }), b: title('b', 9, { state: { timeOffset: 2 } }), d: title('d', 1) };
        const joined = joinTitles(here, found);
        expect(Object.keys(joined).sort()).toEqual(['a', 'b', 'c', 'd']);
        // It was only put into the library here, and that says nothing about where somebody stopped.
        // It is neither of the two any more, and has to win over both on another device.
        expect(joined.a).toMatchObject({ _mtime: '2026-12-20T10:00:00.001Z', _ctime: null, state: { watched: MARKS, timesWatched: 3, timeOffset: 8 } });
        expect(joined.b).toMatchObject({ state: { timeOffset: 2 } });
    });

    it('takes the place where somebody stopped as a whole', () => {
        const at = (video_id, timeOffset, change) => ({ video_id, timeOffset, timeWatched: timeOffset, duration: 100, flaggedWatched: 0, lastWatched: null, overallTimeWatched: 0, noNotif: false, ...change });
        const join = (here, found) => joinTitles({ a: title('a', 20, { state: here }) }, { a: title('a', 10, { state: found }) }).a.state;
        // Another episode was over there. The one that is on here is not.
        expect(join(at('tt1:1:2', 5), at('tt1:1:1', 90, { flaggedWatched: 1 }))).toMatchObject({ video_id: 'tt1:1:2', timeOffset: 5, timeWatched: 5, flaggedWatched: 0 });
        // Never played here.
        expect(join(at(null, 0, { noNotif: true }), at('tt1:1:1', 90, { flaggedWatched: 1, overallTimeWatched: 7 }))).toMatchObject({ video_id: 'tt1:1:1', timeOffset: 90, flaggedWatched: 1, overallTimeWatched: 7, noNotif: true });
        // Taken out of what is to go on with, on purpose.
        expect(join(at('tt1:1:1', 0), at('tt1:1:1', 90))).toMatchObject({ video_id: 'tt1:1:1', timeOffset: 0 });
        const days = ['2026-01-02T00:00:00.000Z', '2026-05-02T00:00:00.000Z'];
        expect(join(at('x', 1, { lastWatched: days[0] }), at('y', 1, { lastWatched: days[1] })).lastWatched).toBe(days[1]);
        expect(join(at('x', 1), at('y', 1, { lastWatched: days[0] })).lastWatched).toBe(days[0]);
        expect(join(at('x', 1), at('y', 1)).lastWatched).toBe(null);
        // Newer here because it was put into the library, or muted. They watched last over there.
        expect(join(at('tt1:1:1', 60, { lastWatched: days[0] }), at('tt1:3:4', 90, { lastWatched: days[1] }))).toMatchObject({ video_id: 'tt1:3:4', timeOffset: 90, lastWatched: days[1] });
        // Only put into the library here, on a later day: the episodes since then are still news.
        expect(join(at(null, 0, { lastWatched: days[1] }), at('tt1:1:1', 90, { lastWatched: days[0] })).lastWatched).toBe(days[0]);
        expect(join(at('x', 1), at('y', 1, { noNotif: true })).noNotif).toBe(true);
        // Newer here for another reason, and they went on with the same episode over there after that.
        expect(join(at('tt1:1:1', 0, { lastWatched: days[0] }), at('tt1:1:1', 160, { lastWatched: days[1] }))).toMatchObject({ timeOffset: 160, lastWatched: days[1] });
    });

    it('keeps the day that a title was put into the library when only one side knows it', () => {
        const day = '2025-01-01T00:00:00.000Z';
        expect(joinTitles({ a: title('a', 20, { _ctime: null }) }, { a: title('a', 10, { _ctime: day }) }).a._ctime).toBe(day);
        expect(joinTitles({ a: title('a', 20, { _ctime: day }) }, { a: title('a', 10, { _ctime: null }) }).a._ctime).toBe(day);
    });

    it('wins on another device also when only its place in the library is new', () => {
        const full = { timeOffset: 0, timesWatched: 0, flaggedWatched: 0, watched: null, lastWatched: null, overallTimeWatched: 0, noNotif: false };
        const played = title('a', 20, { _ctime: null, removed: true, temp: true, state: full });
        const kept = title('a', 10, { _ctime: null, state: full });
        const { a } = joinTitles({ a: played }, { a: kept });
        expect([a.removed, a._mtime]).toEqual([false, '2026-12-20T10:00:00.001Z']);
    });

    it('does not bring back the place of what was taken out of the library', () => {
        const state = { video_id: 'tt1', timeOffset: 40, timesWatched: 0 };
        const gone = (day) => ({ a: title('a', day, { removed: true, state }) });
        const kept = (day, change) => ({ a: title('a', day, { state: change }) });
        const joinBoth = (one, other) => [joinTitles(one, other).a, joinTitles(other, one).a];
        for (const joined of [...joinBoth(kept(20, { video_id: 'tt1', timesWatched: 1 }), gone(26)), ...joinBoth(kept(27), gone(10))]) {
            expect(joined).toMatchObject({ removed: false, state: { timeOffset: 0 } });
        }
        // Not in any of the two libraries.
        expect(joinTitles(gone(1), gone(2)).a).toMatchObject({ removed: true, state: { timeOffset: 40 } });
    });

    it('leaves a title alone that is the same on both sides', async () => {
        const state = { lastWatched: '2026-12-01T00:00:00.000Z', timeWatched: 1, timeOffset: 1, overallTimeWatched: 1, timesWatched: 0, flaggedWatched: 0, duration: 9, video_id: 'tt1:1:1', watched: MARKS, noNotif: false };
        const { a } = await chooseTitles([{ ...title('a', 5, { state }), _ctime: null }]);
        // To the letter: the way back keeps every title that changes.
        expect(JSON.stringify(joinTitles({ a }, { a: JSON.parse(JSON.stringify(a)) }).a)).toBe(JSON.stringify(a));
    });

    it('changes nothing when the same account comes a second time', async () => {
        const [one, other] = [marksOf('tt1:1:8', [0, 7]), marksOf('tt1:0:2', [1])];
        const account = [title('a', 5, { state: { watched: one, timeOffset: 4 } })];
        const first = joinTitles({ a: title('a', 9, { state: { watched: other } }) }, await chooseTitles(account)).a;
        expect(first.state.otherMarks).toEqual([one]);
        // As the core writes it.
        const { otherMarks, noNotif, ...state } = first.state;
        const here = { ...first, state: { ...state, otherMarks, noNotif } };
        expect(JSON.stringify(joinTitles({ a: here }, await chooseTitles(account)).a)).toBe(JSON.stringify(here));
    });

    it('wins on another device over the one with fewer marks', () => {
        const [one, other] = [marksOf('tt1:1:8', [0, 7]), marksOf('tt1:0:2', [1])];
        const account = { a: title('a', 20, { state: { watched: one } }) };
        const [rich, poor] = [{ a: title('a', 10, { state: { watched: other } }) }, {}].map((here) => joinTitles(here, account).a);
        expect(rich.state.otherMarks).toEqual([other]);
        expect(Date.parse(rich._mtime)).toBeGreaterThan(Date.parse(poor._mtime));
    });
});

describe('the marks of a series', () => {
    it('are written anew as they were', async () => {
        const many = Array.from({ length: 1300 }, (_, index) => index).filter((index) => index % 3 !== 1);
        for (const marks of [MARKS, marksOf('tt1:40:12', many), marksOf('kitsu:44:9', [8]), marksOf('a:b:c:1:1', [0]), `tt1:1:1:1:${pack([0])}`]) {
            const { text, isWhole } = await cleanMarks(marks);
            expect([readPlaces(text), isWhole]).toEqual([readPlaces(marks), true]);
        }
    });

    it('stay as they are to the letter when nothing is wrong with them', async () => {
        const packed = zlib.deflateSync(Buffer.from([1, 2, 3]), { level: 1 }).toString('base64');
        expect(await cleanMarks(`tt1:1:18:18:${packed}`)).toEqual({ text: `tt1:1:18:18:${packed}`, isWhole: true });
        // The browser reads letters that the core refuses.
        const bytes = zlib.deflateSync(Buffer.from([255, 3]));
        const sound = bytes.toString('base64');
        expect(sound).toMatch(/[^=]==$/);
        const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
        const loose = `${sound.slice(0, -3)}${letters[letters.indexOf(sound.at(-3)) + 1]}==`;
        const { text } = await cleanMarks(`tt1:1:10:10:${loose}`);
        expect(text).not.toBe(`tt1:1:10:10:${loose}`);
        expect(readPlaces(text).places).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    });

    it('are read as far as they go when their end is missing', async () => {
        const bytes = Buffer.from(pack([255, 3]), 'base64');
        const cut = `tt1:1:10:10:${bytes.subarray(0, bytes.length - 3).toString('base64')}`;
        expect(readPlaces((await cleanMarks(cut)).text).places).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    });

    it('are not taken when they would fill the memory', async () => {
        expect(await cleanMarks(`tt1:1:1:1:${zlib.deflateSync(Buffer.alloc(50 * 1024 * 1024)).toString('base64')}`)).toEqual({ text: null, isWhole: false });
    });

    // The specials come first in the marks, and nobody knows here how many there are. So only the core can join them.
    it('stay those of both sides until the core knows the episodes', () => {
        const [one, other, third] = [marksOf('tt1:1:8', [0, 7]), marksOf('tt1:0:2', [1]), marksOf('tt1:3:1', [30])];
        const seriesOf = (day, watched, otherMarks) => ({ a: title('a', day, { state: { watched, ...(otherMarks ? { otherMarks } : {}) } }) });
        const join = (here, found) => {
            const { watched, otherMarks } = joinTitles(here, found).a.state;
            return [watched, otherMarks];
        };
        expect(join(seriesOf(10, one), seriesOf(20, other))).toEqual([other, [one]]);
        expect(join(seriesOf(20, one), seriesOf(10, other))).toEqual([one, [other]]);
        expect(join(seriesOf(20, null), seriesOf(10, other))).toEqual([other, undefined]);
        expect(join(seriesOf(10, one), seriesOf(20, null))).toEqual([one, undefined]);
        expect(join(seriesOf(10, null), seriesOf(20, null))).toEqual([null, undefined]);
        // The same ones a second time, before anybody opened the series.
        expect(join(seriesOf(10, one, [other]), seriesOf(20, other))).toEqual([other, [one]]);
        expect(join(seriesOf(10, one, [other]), seriesOf(5, third))).toEqual([one, [other, third]]);
    });
});

describe('the watched episodes by their ids', () => {
    const series = (id, state, day = 1) => title(id, day, { type: 'series', state });
    const episode = (season, number, change) => ({ id: `tt1:${season}:${number}`, season, episode: number, released: `20${10 + season}-01-0${number}T00:00:00.000Z`, ...change });
    // As the server tells them: the specials at the end, and not in order.
    const LIST = [episode(1, 2), episode(1, 1), episode(1, 3), episode(2, 1), episode(0, 1), episode(0, 2)];
    let asked;
    const answerWith = (lists) => {
        asked = [];
        global.fetch = async (address) => {
            asked.push(address);
            const videos = lists[/series\/(.*)\.json$/.exec(address)[1]];
            if (videos === undefined) throw new Error('No way');
            return { ok: videos !== null, json: async () => ({ meta: { videos } }) };
        };
    };
    afterEach(() => { delete global.fetch; });

    it('are one run where they follow one another, as the core writes them', () => {
        expect(joinEpisodes([])).toEqual([]);
        expect(joinEpisodes(['tt1:1:3', 'tt1:1:1', 'b', ['tt1:1:', 4, 9], 'tt1:10:1', 'tt1:1:2', 'a', 'b', ['tt1:1:', 5, 6], 'tt1:1:11'])).toEqual([['tt1:10:', 1, 1], ['tt1:1:', 1, 9], ['tt1:1:', 11, 11], 'a', 'b']);
        // Another way to write a number is no number.
        expect(joinEpisodes(['tt1:1:01', 'tt1:1:'])).toEqual(['tt1:1:', 'tt1:1:01']);
    });

    it('come from the places in the list that the account had', async () => {
        answerWith({ tt1: LIST });
        // Two specials come first there, and then the first season.
        const watched = marksOf('tt1:1:3', [0, 2, 4]);
        const { tt1 } = await nameEpisodes({ tt1: series('tt1', { watched, timeOffset: 5 }) });
        expect(tt1.state).toEqual({ timeOffset: 5, timesWatched: 0, flaggedWatched: 0, watched, watchedVideos: [['tt1:0:', 1, 1], ['tt1:1:', 1, 1], ['tt1:1:', 3, 3]] });
        // One special came to the list after the marks were written.
        const before = await nameEpisodes({ tt1: series('tt1', { watched: marksOf('tt1:1:3', [1, 3]) }) });
        expect(before.tt1.state.watchedVideos).toEqual([['tt1:1:', 1, 1], ['tt1:1:', 3, 3]]);
    });

    it('are asked for only where there are marks to name', async () => {
        answerWith({ tt1: LIST });
        const library = {
            tt1: series('tt1', { watched: MARKS }), tt2: series('tt2'), tt3: title('tt3', 1, { state: { watched: MARKS } }),
            'kitsu:4': series('kitsu:4', { watched: MARKS }), tt5: series('tt5', { watched: MARKS, watchedVideos: ['tt5:1:1'] }), tt6: series('tt6', { watched: MARKS }),
        };
        const named = await nameEpisodes(library);
        expect(asked.map((address) => address.split('/').pop()).sort()).toEqual(['tt1.json', 'tt6.json']);
        expect(Object.keys(named)).toEqual(Object.keys(library));
        // There was no answer for the last one, so its places stay.
        for (const id of ['tt2', 'tt3', 'kitsu:4', 'tt5', 'tt6']) expect(named[id]).toBe(library[id]);
    });

    it('leave the marks alone that belong to another list', async () => {
        const [here, other] = [marksOf('tt1:1:1', [2]), marksOf('tt1:9:9', [40])];
        for (const [list, state] of [
            [LIST, { watched: here, otherMarks: [other], watchedVideos: [['tt1:1:', 1, 1]] }],
            [[], { watched: here, otherMarks: [other] }], [null, { watched: here, otherMarks: [other] }], [{}, { watched: here, otherMarks: [other] }],
        ]) {
            answerWith({ tt1: list });
            const { tt1 } = await nameEpisodes({ tt1: series('tt1', { watched: here, otherMarks: [other] }) });
            expect(tt1.state).toEqual({ timeOffset: 0, timesWatched: 0, flaggedWatched: 0, ...state });
        }
        answerWith({ tt1: LIST });
        const { tt1 } = await nameEpisodes({ tt1: series('tt1', { watched: other, otherMarks: [here] }) });
        expect(tt1.state).toMatchObject({ watched: other, otherMarks: [other], watchedVideos: [['tt1:1:', 1, 1]] });
    });

    it('of both sides come together, and places wait only where nobody knows the ids', () => {
        const [one, other, third] = [marksOf('tt1:1:8', [0, 7]), marksOf('tt1:0:2', [1]), marksOf('tt1:3:1', [30])];
        const join = (here, found) => {
            const { watched, watchedVideos, otherMarks } = joinTitles({ a: series('a', here, 20) }, { a: series('a', found, 10) }).a.state;
            return { watched, watchedVideos, otherMarks };
        };
        const [ids, more] = [{ watched: one, watchedVideos: [['a:1:', 1, 3]] }, { watched: other, watchedVideos: [['a:1:', 3, 5], 'x'] }];
        expect(join(ids, more)).toEqual({ watched: one, watchedVideos: [['a:1:', 1, 5], 'x'], otherMarks: undefined });
        expect(join(ids, { watched: other, otherMarks: [third] })).toEqual({ ...ids, otherMarks: [other, third] });
        expect(join({ watched: other }, { ...ids, otherMarks: [third] })).toEqual({ ...ids, otherMarks: [other, third] });
        expect(join(ids, { watched: null })).toEqual({ ...ids, otherMarks: undefined });
        // The core does not read these either.
        for (const watchedVideos of ['x', {}, [['a:1:', 3, 1]], [['a', 1, 2]], [['a:1:', 1]], [7], [['a:1:', 1, 1e12]]]) {
            expect(join({ watched: third, watchedVideos }, ids)).toEqual({ ...ids, otherMarks: [third] });
        }
    });

    it('do not wait beside the places that they came from', () => {
        // The app was signed in to the account, so it has the same marks, and nobody gave them their ids here.
        const [one, third] = [marksOf('tt1:1:8', [0, 7]), marksOf('tt1:3:1', [30])];
        const found = { watched: one, watchedVideos: [['a:1:', 1, 3]] };
        for (const [here, day] of [[5, 9], [9, 5]]) {
            const join = (state, more) => joinTitles({ a: series('a', state, here) }, { a: series('a', { ...found, ...more }, day) }).a.state;
            expect(join({ watched: one })).toMatchObject(found);
            expect(join({ watched: one }).otherMarks).toBeUndefined();
            expect(join({ watched: one, otherMarks: [third] }).otherMarks).toEqual([third]);
            // Those that got no ids say so themselves.
            expect(join({ watched: one }, { otherMarks: [one] }).otherMarks).toEqual([one]);
        }
    });

    it('are told apart from those that nobody can name', async () => {
        const { signal } = new AbortController();
        answerWith({ tt1: LIST, tt2: LIST, tt3: LIST });
        const { lost, titles } = await nameAll({
            // There was a special before the others, and it is gone from the list.
            tt1: series('tt1', { watched: marksOf('tt1:1:3', [0, 3, 5]) }),
            tt2: series('tt2', { watched: marksOf('tt1:1:1', [2]) }),
        }, signal);
        expect(lost).toBe(1);
        // Those with a name come along.
        expect(titles.tt1.state.watchedVideos).toEqual([['tt1:1:', 1, 1], ['tt1:1:', 3, 3]]);
    });

    it('take the first of two episodes with the same id', async () => {
        answerWith({ tt1: [episode(1, 1), episode(1, 2), episode(1, 1, { season: 3 }), episode(1, 3)] });
        const { tt1 } = await nameEpisodes({ tt1: series('tt1', { watched: marksOf('tt1:1:3', [0, 2]) }) });
        expect(tt1.state.watchedVideos).toEqual([['tt1:1:', 1, 1], ['tt1:1:', 3, 3]]);
    });

    it('are not asked for any more when the person has gone away', async () => {
        const away = new AbortController();
        const signals = [];
        global.fetch = (_, { signal }) => {
            signals.push(signal);
            return new Promise((_resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); });
        };
        const library = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`tt${index}`, series(`tt${index}`, { watched: MARKS })]));
        const naming = nameAll(library, away.signal);
        expect(signals).toHaveLength(8);
        away.abort();
        global.fetch = async (_, { signal }) => { signal.throwIfAborted(); };
        expect(await naming).toEqual({ titles: library, lost: 0 });
    });

    it('change nothing when they are the same on both sides, and win over fewer', () => {
        const at = (day, watchedVideos) => ({ a: { ...series('a', { watched: MARKS, watchedVideos, lastWatched: null, overallTimeWatched: 0, noNotif: false }, day), _ctime: null } });
        const [many, few] = [[['a:1:', 1, 9], 'x'], [['a:1:', 1, 2]]];
        expect(joinTitles(at(5, many), at(2, few)).a._mtime).toBe(at(5).a._mtime);
        const [rich, poor] = [joinTitles(at(5, few), at(2, many)).a, joinTitles(at(5, few), at(2, ['y'])).a];
        expect(Date.parse(rich._mtime)).toBeGreaterThan(Date.parse(poor._mtime));
    });

    it('bring a title along that has nothing else', async () => {
        const chosen = joinTitles({}, { a: series('a', { watchedVideos: ['a:1:1'] }) });
        expect(chosen.a.state.watchedVideos).toEqual(['a:1:1']);
    });
});

describe('choosing add-ons', () => {
    it('drops what is not an add-on, and the files of another computer', async () => {
        const files = addon('local', { flags: { official: true }, url: 'http://127.0.0.1:11470/local-addon/manifest.json' });
        const own = addon('mine', { url: 'http://127.0.0.1:7000/manifest.json' });
        const addons = [null, {}, { manifest: {} }, addon('bad', { url: 'javascript:1' }), { ...addon('x'), manifest: { id: 'x' } }, files, own, cinemeta];
        expect(await chooseAddons(addons)).toEqual([own, cinemeta]);
        expect(await countLost({ addons })).toEqual({ ...NONE, addons: 5 });
        // The app has its own copy of an official one.
        expect(await countLost({ addons: [{ ...cinemeta, manifest: {} }] })).toEqual(NONE);
    });

    it('drops only the one that the core would refuse', async () => {
        const change = (manifest) => ({ ...addon('odd'), manifest: { ...addon('odd').manifest, ...manifest } });
        for (const manifest of [
            { version: '1.0' }, { version: 'v1.0.0' }, { version: '01.0.0' }, { version: 1 }, { id: 5 }, { name: null }, { contactEmail: 5 }, { description: {} },
            { types: 'movie' }, { types: [1] }, { resources: [{}] }, { resources: [{ name: 'meta', types: 'movie' }] }, { resources: [5] }, { idPrefixes: 'tt' },
            { catalogs: null }, { catalogs: [{ type: 'movie' }] }, { catalogs: [{ id: 'a', type: 'movie', name: 5 }] }, { catalogs: [{ id: 'a', type: 'movie', extra: 5, extraRequired: null }] },
            { addonCatalogs: [{ id: 'a' }] }, { behaviorHints: null }, { behaviorHints: { adult: 'no' } },
        ]) expect([manifest, await chooseAddons([addon('a'), change(manifest)])]).toEqual([manifest, [addon('a')]]);

        for (const manifest of [
            { version: '1.0.0-beta.2+5' }, { name: '' }, { contactEmail: null, description: 'text', logo: 5, background: '' }, { resources: ['stream', { name: 'meta', types: null, idPrefixes: ['tt'] }], idPrefixes: null },
            { catalogs: [{ id: 'a', type: 'movie', extra: [{ name: 'genre', isRequired: true, options: ['x'], optionsLimit: 2 }, { name: 'skip', options: null }] }, { id: 'b', type: 'movie', name: null, extraSupported: ['search'], extraRequired: [] }, { id: 'c', type: 'movie' }] },
            { catalogs: undefined, behaviorHints: { configurable: true, more: 'x' } }, { behaviorHints: [] },
        ]) expect(await chooseAddons([change(manifest)])).toEqual([change(manifest)]);
    });

    it('writes an address as the core does', async () => {
        const [odd] = await chooseAddons([addon('a', { url: 'https://A.example.com/{"k":1}/manifest.json' })]);
        expect(odd.transportUrl).toBe('https://a.example.com/%7B%22k%22:1%7D/manifest.json');
        expect(await chooseAddons([addon('a', { url: 'https://' }), addon('a', { url: 5 })])).toEqual([]);
    });

    it('keeps the order of the account for somebody who added nothing here', () => {
        const [a, b] = [addon('a'), addon('b')];
        const watchhub = addon('watchhub', { flags: { official: true } });
        const other = { ...cinemeta, transportUrl: 'https://old.example.com/manifest.json' };
        expect(joinAddons([cinemeta, watchhub], [a, other, b])).toEqual([a, other, b, watchhub]);
    });

    it('puts the new ones after those that are here', () => {
        const [a, b] = [addon('a'), addon('b')];
        // The same add-on with other settings is another one.
        const again = addon('a', { url: 'https://a.example.com/other/manifest.json' });
        expect(joinAddons([cinemeta, a], [{ ...cinemeta, transportUrl: 'https://old.example.com/manifest.json' }, a, again, b])).toEqual([cinemeta, a, again, b]);
    });

    it('keeps the copy of the app next to one of somebody\'s own with the same id', () => {
        const own = addon('cinemeta', { url: 'https://own.example.com/config/manifest.json' });
        expect(joinAddons([cinemeta], [own])).toEqual([own, cinemeta]);
        expect(joinAddons([cinemeta, addon('a')], [own])).toEqual([cinemeta, addon('a'), own]);
    });
});

describe('moving in', () => {
    const before = () => {
        put('profile', { auth: null, addons: [cinemeta], settings: { interfaceLanguage: 'ara' } });
        put('library', { uid: null, items: { here: title('here', 3) } });
        put('library_recent', { uid: null, items: { both: title('both', 9) } });
    };
    const here = { addons: [cinemeta], settings: { interfaceLanguage: 'eng' } };
    const found = { both: title('both', 2, { state: { timesWatched: 2 } }), there: title('there', 1) };
    const joinedBoth = { ...title('both', 9, { state: { timesWatched: 2, overallTimeWatched: 0, lastWatched: null, noNotif: false } }), _mtime: '2026-12-09T10:00:00.001Z', _ctime: null };
    // The start that is told here is the one of an account that was read whole.
    const startWith = (chosen) => startMoving({ lost: NONE, source: 'account', here, others: [], own: {}, ...chosen });

    it('puts it next to what is here', () => {
        before();
        startWith({ titles: found, addons: [addon('a'), cinemeta] });
        expect(readLibrary()).toEqual({ here: title('here', 3), both: title('both', 9) });
        prepareStart();
        expect(readLibrary()).toEqual({ here: title('here', 3), both: joinedBoth, there: title('there', 1) });
        expect(get('profile')).toEqual({ auth: null, addons: [addon('a'), cinemeta], settings: { interfaceLanguage: 'ara' } });
        expect(takeResult()).toBe(null);

        finishStart();
        expect(takeResult()).toEqual({ person: null, isDone: true, lost: NONE, source: 'account', titles: ['both', 'there'], addons: ['https://a.example.com/manifest.json'], came: [], left: [], isOpen: false });
        const after = Object.fromEntries(stored);
        expect(Object.keys(after).sort()).toEqual(['library_recent', 'profile']);
        expect(undoChanges()).toBe(false);
        prepareStart();
        expect(Object.fromEntries(stored)).toEqual(after);
        // The next page takes it, and asks nobody who is there.
        expect([...waiting.keys()]).toEqual(['person-arrival']);
    });

    it('goes on without the account of somebody who is signed in', () => {
        put('profile', { auth: { key: 'SECRET-1', user: { _id: 'me' } }, addons: [cinemeta, addon('mine')], settings: {} });
        put('library', { uid: 'me', items: { old: title('old', 3) } });
        startWith({ titles: { there: title('there', 1) }, addons: [cinemeta, addon('mine')] });
        prepareStart();
        finishStart();
        expect(get('profile')).toEqual({ auth: null, addons: [cinemeta, addon('mine')], addonsLocked: false, settings: {} });
        expect(get('library_recent').uid).toBe(null);
        expect(Object.keys(readLibrary()).sort()).toEqual(['old', 'there']);
        expect([...stored.values()].join()).not.toMatch(/SECRET/);
    });

    it('takes the add-ons along when the core has written nothing yet', () => {
        startWith({ titles: found, addons: [addon('a')] });
        prepareStart();
        expect(get('profile')).toEqual({ auth: null, addons: [addon('a'), cinemeta], settings: { interfaceLanguage: 'eng' } });
        expect(Object.keys(readLibrary()).sort()).toEqual(['both', 'there']);
    });

    it('leaves it in the two parts of the core, so the first save needs no room', () => {
        const many = Object.fromEntries(Array.from({ length: 260 }, (_, index) => [`tt${index}`, { ...title(`tt${index}`, 1), _mtime: new Date(Date.UTC(2020, 0, 1, index)).toISOString() }]));
        before();
        startWith({ titles: many, addons: [] });
        prepareStart();
        const [recent, others] = [get('library_recent').items, get('library').items];
        expect([Object.keys(recent).length, Object.keys(others).length]).toEqual([200, 62]);
        const times = (items) => Object.values(items).map(({ _mtime }) => Date.parse(_mtime));
        expect(Math.min(...times(recent))).toBeGreaterThan(Math.max(...times(others)));
        expect(Object.keys(readLibrary()).length).toBe(262);
    });

    it('counts what did not arrive', () => {
        before();
        startWith({ titles: found, addons: [addon('a'), cinemeta] });
        prepareStart();
        finishStart();
        const result = takeResult();
        expect(findMissing(result, readLibrary(), get('profile').addons)).toEqual(NONE);
        // Nor does it forget what could not even start on its way.
        expect(findMissing({ ...result, lost: { titles: 2, addons: 1, marks: 3 } }, { both: found.both }, get('profile').addons)).toEqual({ titles: 3, addons: 1, marks: 3 });
        // An official one can have another address here, so nobody misses it.
        expect(result.addons.length).toBe(get('profile').addons.filter(isOwn).length);
        expect(findMissing(result, { both: found.both }, [cinemeta])).toEqual({ titles: 1, addons: 1, marks: 0 });
    });

    it('tries once more without the add-ons, and then leaves everything as it was', () => {
        before();
        const start = Object.fromEntries(stored);
        startWith({ titles: found, addons: [addon('a'), cinemeta] });
        prepareStart();
        expect(refuseStart()).toBe(true);
        expect(Object.fromEntries(stored)).toEqual(start);

        prepareStart();
        expect(get('profile').addons).toEqual([cinemeta]);
        expect(Object.keys(readLibrary()).length).toBe(3);
        expect(refuseStart()).toBe(true);

        prepareStart();
        expect(refuseStart()).toBe(false);
        expect(Object.fromEntries(stored)).toEqual(start);
        finishStart();
        expect(takeResult().isDone).toBe(false);
    });

    it('takes the add-ons along also when the page was loaded again in between, but not for ever', () => {
        before();
        const start = Object.fromEntries(stored);
        startWith({ titles: found, addons: [addon('a'), cinemeta] });
        for (let index = 0; index < 4; index++) {
            prepareStart();
            expect(get('profile').addons).toEqual([addon('a'), cinemeta]);
        }
        prepareStart();
        expect(Object.fromEntries(stored)).toEqual(start);
        expect(takeResult().isDone).toBe(false);
    });

    it('leaves everything as it was when the app is closed before the core has read it', () => {
        put('profile', { auth: { key: 'SECRET-1', user: { _id: 'me' } }, addons: [cinemeta], settings: {} });
        put('library', { uid: 'me', items: { old: title('old', 3) } });
        const start = Object.fromEntries(stored);
        startWith({ titles: found, addons: [addon('a')] });
        prepareStart();
        expect(Object.keys(readLibrary()).length).toBe(3);

        // The window is gone, and what waited in it. A new page also knows nothing of the changes.
        waiting.clear();
        const next = loadSource('src/common/OnDevice/onDevice.ts', {});
        next.prepareStart();
        expect(Object.fromEntries(stored)).toEqual(start);
        next.finishStart();
        expect(Object.fromEntries(stored)).toEqual(start);
        expect(next.undoChanges()).toBe(false);
    });

    it('does not take what a page that was reloaded in between left for what was there before', () => {
        before();
        const start = Object.fromEntries(stored);
        startWith({ titles: found, addons: [addon('a')] });
        prepareStart();
        const next = loadSource('src/common/OnDevice/onDevice.ts', {});
        next.prepareStart();
        expect(next.undoChanges()).toBe(true);
        expect(Object.fromEntries(stored)).toEqual(start);
    });

    it('says so when there is no room for it', () => {
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        for (const key of ['before-this-start', 'library_recent', 'profile']) {
            stored.clear();
            before();
            const start = Object.fromEntries(stored);
            startWith({ titles: found, addons: [addon('a'), cinemeta] });
            local.failsAt = key;
            prepareStart();
            expect(Object.fromEntries(stored)).toEqual(start);
            finishStart();
            expect(takeResult().isDone).toBe(false);
        }
        console.error.mockRestore();
    });

    it('starts nothing when the window has no room to keep it', () => {
        session.failsAt = 'moving-request';
        expect(() => startWith({ titles: found, addons: [] })).toThrow();
        before();
        const start = Object.fromEntries(stored);
        prepareStart();
        expect(Object.fromEntries(stored)).toEqual(start);
    });

    it('does nothing for somebody else on this device', () => {
        before();
        waiting.set('moving-request', JSON.stringify({ person: 'other', titles: found, addons: [], tries: 0 }));
        const start = Object.fromEntries(stored);
        prepareStart();
        expect(Object.fromEntries(stored)).toEqual(start);
        waiting.set('moving-result', JSON.stringify({ person: 'other', isDone: true, lost: NONE, source: 'account', titles: [], addons: [] }));
        expect(takeResult()).toBe(null);
    });
});

describe('the other profiles of an account', () => {
    const profiles = { me: { name: 'Me', hasPin: true }, kid: { name: 'Kid', avatar: 3, canManageAddons: false }, guest: { name: 'Guest', hasPin: true, gravatar: `https://gravatar.com/avatar/${'a'.repeat(64)}` } };
    const PINS = { me: '1111', kid: '', guest: '2222' };
    const signIn = { type: 'Login', email: 'a', password: 'b' };
    let asked;
    beforeEach(() => {
        asked = [];
        global.fetch = jest.fn(async (url, { body }) => {
            const [method, question] = [url.replace('https://api.strem.io/api/', ''), JSON.parse(body)];
            asked.push([method, question]);
            const answer = {
                login: () => ({ result: { authKey: 'KEY', user: { _id: 'me', premiumPrefs: { userProfiles: profiles } } } }),
                'premiumPrefs/authenticateProfile': ({ profileId, pin }) => pin === PINS[profileId] ? { result: { authKey: `KEY-${profileId}`, user: { _id: profileId } } } : { error: { code: 1, message: 'Invalid PIN' } },
                datastoreGet: ({ authKey }) => ({ result: [title(`of-${authKey}`, 1)] }),
                addonCollectionGet: ({ authKey }) => ({ result: { addons: [cinemeta, addon(authKey.toLowerCase())] } }),
                logout: () => ({ result: { success: true } }),
            }[method](question);
            return { json: async () => answer };
        });
    });
    afterEach(() => { delete global.fetch; });

    it('are all known, the main one first', async () => {
        const { profiles, found } = await visit(signIn, true);
        expect(found.titles[0]._id).toBe('of-KEY');
        expect(profiles.map(({ id, name, isMain, hasPin, canManageAddons, avatar }) => [id, name, isMain, hasPin, canManageAddons, avatar])).toEqual([['me', 'Me', true, true, true, null], ['guest', 'Guest', false, true, true, null], ['kid', 'Kid', false, false, false, 3]]);
        expect(profiles[1].gravatarHash).toBe('a'.repeat(64));
        // The key stays with the visit until it is over, and goes back once.
        expect(asked.some(([method]) => method === 'logout')).toBe(false);
    });

    it('open with their own PIN only, and nobody is signed out anywhere else', async () => {
        const { open, read, leave } = await visit(signIn, true);
        expect((await read('kid')).titles[0]._id).toBe('of-KEY-kid');
        await expect(read('guest')).rejects.toMatchObject({ type: 'API' });
        await expect(open('guest', '1234')).rejects.toMatchObject({ type: 'API' });
        await open('guest', '2222');
        expect((await read('guest')).titles[0]._id).toBe('of-KEY-guest');
        await Promise.all([leave(), leave()]);
        expect(asked.filter(([method]) => method === 'logout').map(([, { authKey }]) => authKey)).toEqual(['KEY']);
    });

    it('are never taken for somebody else', async () => {
        const { open } = await visitOwnAccount('KEY', []);
        global.fetch = async () => ({ json: async () => ({ result: { authKey: 'KEY-kid', user: { _id: 'kid' } } }) });
        await expect(open('guest', '')).rejects.toMatchObject({ type: 'Env' });
    });

    const other = (id, change) => ({ id, name: id, avatar: 2, gravatarHash: null, canManageAddons: true, pin: null, titles: { [`film-${id}`]: title(`film-${id}`, 1) }, addons: [cinemeta, addon(id)], lost: { titles: 0, addons: 0, marks: 1 }, ...change });
    const start = (others, own = {}) => {
        startMoving({ titles: { mine: title('mine', 1) }, addons: [], lost: NONE, source: 'profile', here: { addons: [cinemeta], settings: {} }, others, own });
        prepareStart();
        finishStart();
        return takeResult();
    };
    const signedIn = () => {
        put('profile', { auth: { key: 'SECRET-1', user: { _id: 'me' } }, addons: [cinemeta, addon('mine')], settings: { interfaceLanguage: 'eng', hardwareDecoding: false }, inactiveSettings: { kid: { interfaceLanguage: 'ara', hardwareDecoding: true } } });
        stored.set('schema_version', '1');
        put('custom-themes', { selected: 'noir-najd' });
        put('watch-progress:kid:tt1', { 'tt1': { time: 5, duration: 100, updated: 7 } });
        stored.set('custom-avatar:kid', 'PICTURE');
    };

    it('get a room of their own with what they had', () => {
        signedIn();
        const pin = { salt: 's', hash: 'h' };
        expect(start([other('kid', { pin })], { name: 'Me', avatar: 1, gravatarHash: null, pin: null })).toMatchObject({ isDone: true, came: ['kid'], left: [], lost: { titles: 0, addons: 0, marks: 1 } });
        const { people, own, selected } = get('people');
        expect([selected, own]).toEqual([null, { name: 'Me', avatar: 1, gravatarHash: null, pin: null }]);
        expect(people).toEqual([{ id: 'stremio-kid', name: 'kid', avatar: 2, gravatarHash: null, canManageAddons: true, pin }]);
        const profile = get('person:stremio-kid:profile');
        expect(profile.auth).toBe(null);
        expect(profile.addons.map(({ manifest }) => manifest.id)).toEqual(['cinemeta', 'kid']);
        // Their language, but the computer is the same one.
        expect(profile.settings).toMatchObject({ interfaceLanguage: 'ara', hardwareDecoding: false });
        expect(get('person:stremio-kid:library_recent')).toEqual({ uid: null, items: { 'film-kid': title('film-kid', 1) } });
        expect(get('person:stremio-kid:custom-themes')).toEqual({ selected: 'noir-najd' });
        expect(Object.keys(get('person:stremio-kid:watch-progress:guest:tt1'))).toEqual(['tt1']);
        expect([stored.has('watch-progress:kid:tt1'), stored.has('custom-avatar:kid'), stored.get('custom-avatar:stremio-kid')]).toEqual([false, false, 'PICTURE']);
        expect(Object.keys(readLibrary())).toEqual(['mine']);
        expect([...stored.values()].join()).not.toMatch(/SECRET/);
    });

    it('are not there twice when the account comes again', () => {
        signedIn();
        start([other('kid')]);
        put('person:stremio-kid:custom-themes', { selected: 'retrio' });
        start([other('kid', { name: 'New name', titles: { more: title('more', 2) } })]);
        expect(get('people').people.map(({ name }) => name)).toEqual(['kid']);
        expect(Object.keys(get('person:stremio-kid:library_recent').items).sort()).toEqual(['film-kid', 'more']);
        expect(get('person:stremio-kid:profile').addons.length).toBe(2);
        expect(get('person:stremio-kid:custom-themes')).toEqual({ selected: 'retrio' });
    });

    it('are closed here once they closed theirs, and keep the PIN that they have here', () => {
        signedIn();
        const getPins = () => get('people').people.map(({ pin }) => pin?.hash ?? null);
        start([other('kid')]);
        expect(getPins()).toEqual([null]);
        start([other('kid', { pin: { salt: 's', hash: 'first' } })]);
        expect(getPins()).toEqual(['first']);
        start([other('kid', { pin: { salt: 's', hash: 'second' } })]);
        start([other('kid')]);
        expect(getPins()).toEqual(['first']);
    });

    it('stay in the account as a whole when there is no room, and the rest still comes', () => {
        const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        signedIn();
        local.failsAt = 'person:stremio-kid:profile';
        expect(start([other('kid'), other('guest')])).toMatchObject({ isDone: true, came: ['guest'], left: ['kid'], lost: { titles: 0, addons: 0, marks: 1 } });
        expect([...stored.keys()].filter((key) => key.startsWith('person:stremio-kid:'))).toEqual([]);
        expect(get('people').people.map(({ id }) => id)).toEqual(['stremio-guest']);
        expect(stored.has('watch-progress:kid:tt1')).toBe(true);
        error.mockRestore();
    });

    it('come to a device where nobody changed anything yet', () => {
        stored.set('schema_version', '1');
        expect(start([other('kid')])).toMatchObject({ isDone: true, came: ['kid'], left: [] });
        expect(get('person:stremio-kid:profile').addons.map(({ manifest }) => manifest.id)).toEqual(['cinemeta', 'kid']);
    });

    it('keep their picture when there is no room for it at its new place', () => {
        const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        signedIn();
        local.failsAt = 'custom-avatar:stremio-kid';
        expect(start([other('kid')])).toMatchObject({ came: ['kid'], left: [] });
        expect(stored.get('custom-avatar:kid')).toBe('PICTURE');
        error.mockRestore();
    });

    it('come without a word about the PIN only when it is here', () => {
        const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        const pin = { salt: 's', hash: 'h' };
        signedIn();
        expect(start([], { name: 'Me', pin }).isOpen).toBe(false);
        local.failsAt = 'people';
        expect(start([], { name: 'Me', pin }).isOpen).toBe(true);
        local.failsAt = 'people';
        expect(start([], { name: 'Me', pin: null }).isOpen).toBe(false);
        error.mockRestore();
    });

    it('leave the first person alone when somebody else brings an account', () => {
        put('people', { selected: 'x', people: [{ id: 'x', name: 'Sara' }], own: { name: 'Aziz' } });
        const { bringOthers } = loadSource('src/common/Moving/others.ts', { nobody: {} });
        expect(bringOthers([], { name: 'Somebody', avatar: 4 })).toEqual({ came: [], left: [], lost: [], isOpen: false });
        expect(get('people').own).toEqual({ name: 'Aziz' });
    });

    it('do not come when the person of now could not move', () => {
        signedIn();
        const before = Object.fromEntries(stored);
        startMoving({ titles: { mine: title('mine', 1) }, addons: [], lost: NONE, source: 'profile', here: { addons: [], settings: {} }, others: [other('kid')], own: { name: 'Me' } });
        for (let index = 0; index < 5; index++) {
            prepareStart();
            refuseStart();
        }
        finishStart();
        expect(takeResult()).toMatchObject({ isDone: false, came: [], left: ['kid'] });
        expect(Object.fromEntries(stored)).toEqual(before);
    });
});
