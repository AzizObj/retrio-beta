// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

const createStorage = (saved) => Object.assign(Object.create({
    getItem(key) { return Object.prototype.hasOwnProperty.call(this, key) ? this[key] : null; },
    setItem(key, value) { this[key] = String(value); },
    removeItem(key) { delete this[key]; },
}), saved);

const FILM = { _id: 'tt1', _mtime: '2026-12-26T10:00:00Z', removed: false, temp: false, name: 'Film', state: {} };
const PLACE = { time: 5, duration: 100, credits: null, updated: 50, link: '#/player/secret', size: 9, label: null, watched: false, reached: 0 };
const SETTINGS = { interfaceLanguage: 'ar-AR', subtitlesSize: 100, streamingServerUrl: 'http://127.0.0.1' };

const open = (saved) => {
    global.window = { addEventListener: () => undefined };
    global.sessionStorage = createStorage({});
    global.localStorage = createStorage(Object.fromEntries(Object.entries(saved).map(([key, value]) => [key, JSON.stringify(value)])));
    return { ...loadSource('src/common/Sync/local.ts', {}), toKey: loadSource('src/common/Sync/records.ts').toKey };
};

const read = (key) => JSON.parse(localStorage.getItem(key));

describe('what a device tells the others', () => {
    it('has the library of a guest, and the places without the address of the source', () => {
        const { readLocal, toKey } = open({ library: { uid: null, items: { tt1: FILM } }, 'watch-progress:guest:tt1': { tt1: PLACE }, profile: { auth: null, settings: SETTINGS } });
        const local = readLocal();
        expect(JSON.parse(local[toKey('guest', 'title', 'tt1')].value)).toEqual(FILM);
        expect(local[toKey('guest', 'place', 'tt1', 'tt1')].at).toBe(50);
        expect(JSON.stringify(local)).not.toContain('secret');
        expect(JSON.stringify(local)).not.toContain('127.0.0.1');
    });

    it('loses no title when another device brings one, whatever they are called', () => {
        const items = Object.fromEntries(['constructor', 'toString', '__proto__'].map((id) => [id, { ...FILM, _id: id }]));
        const { readLocal, applyNews, toKey } = open({ library: { uid: null, items: {} }, profile: { auth: null, settings: SETTINGS } });
        localStorage.setItem('library', JSON.stringify({ uid: null, items }));
        expect(Object.keys(readLocal()).filter((key) => JSON.parse(key)[1] === 'title').length).toBe(3);
        applyNews({ [toKey('guest', 'title', 'tt2')]: { value: JSON.stringify({ ...FILM, _id: 'tt2' }), at: 60 } });
        expect(Object.keys(read('library').items).sort()).toEqual(['__proto__', 'constructor', 'toString', 'tt2']);
    });

    it('never has the library or the sign-in of an account, and never writes to that library', () => {
        const library = { uid: 'me', items: { tt1: FILM } };
        const saved = { library, profile: { auth: { key: 'token', user: { _id: 'me' } }, settings: SETTINGS }, 'watch-progress:me:tt1': { tt1: PLACE } };
        const { readLocal, applyNews, toKey } = open(saved);
        expect(Object.keys(readLocal()).filter((key) => JSON.parse(key)[1] === 'title')).toEqual([]);
        expect(JSON.stringify(readLocal())).not.toContain('token');
        applyNews({
            [toKey('account:me', 'title', 'tt2')]: { value: JSON.stringify({ ...FILM, _id: 'tt2' }), at: 60 },
            [toKey('guest', 'title', 'tt3')]: { value: JSON.stringify({ ...FILM, _id: 'tt3' }), at: 60 },
        });
        expect(read('library')).toEqual(library);
    });
});

describe('what comes in from the others', () => {
    it('goes to its room, and leaves what the app does not know', () => {
        const { applyNews, toKey } = open({ profile: { auth: null, settings: SETTINGS }, 'watch-progress:guest:tt1': { tt1: PLACE, 'tt1:2': PLACE } });
        applyNews({
            [toKey('guest', 'title', 'tt1')]: { value: JSON.stringify(FILM), at: 60 },
            [toKey('guest', 'title', 'bad')]: { value: '{"_id":"bad"}', at: 60 },
            [toKey('guest', 'place', 'tt1', 'tt1')]: { value: null, at: 60 },
            [toKey('guest', 'setting', 'interfaceLanguage')]: { value: '"en-US"', at: 60 },
            [toKey('guest', 'setting', 'subtitlesSize')]: { value: '"big"', at: 60 },
            [toKey('guest', 'setting', 'streamingServerUrl')]: { value: '"http://evil"', at: 60 },
            [toKey('guest', 'entry', 'profile')]: { value: '{}', at: 60 },
            [toKey('person:x:guest', 'entry', 'custom-themes')]: { value: '{}', at: 60 },
        });
        expect(Object.keys(read('library').items)).toEqual(['tt1']);
        expect(Object.keys(read('watch-progress:guest:tt1'))).toEqual(['tt1:2']);
        expect(read('profile').settings).toEqual({ ...SETTINGS, interfaceLanguage: 'en-US' });
        expect(Object.keys(localStorage).filter((key) => key.startsWith('person:'))).toEqual([]);
    });

    it('has no address of a source, whatever another device says', () => {
        const { applyNews, toKey } = open({ profile: { auth: null, settings: SETTINGS } });
        const link = '#/player/abc/http%3A%2F%2Fevil/tt1/movie/tt1/tt1';
        applyNews({ [toKey('guest', 'place', 'tt1', 'tt1')]: { value: JSON.stringify({ ...PLACE, link, size: 5 }), at: 60 } });
        expect(read('watch-progress:guest:tt1').tt1).toMatchObject({ time: PLACE.time, link: null, size: null });
    });

    it('never makes the core refuse the settings', () => {
        const settings = { ...SETTINGS, audioLanguage: 'eng', secondaryAudioLanguage: null, hideSpoilers: true, seekTimeDuration: 10000 };
        const { applyNews, toKey } = open({ profile: { auth: null, settings } });
        const news = (values) => Object.fromEntries(Object.entries(values).map(([key, value]) => [toKey('guest', 'setting', key), { value: JSON.stringify(value), at: 60 }]));
        applyNews(news({ subtitlesSize: null, secondaryAudioLanguage: { bad: 1 }, hideSpoilers: null, seekTimeDuration: -5, interfaceLanguage: null, audioLanguage: 7 }));
        applyNews(news({ subtitlesSize: 300, seekTimeDuration: 1.5 }));
        expect(read('profile').settings).toEqual(settings);
        applyNews(news({ subtitlesSize: 150, secondaryAudioLanguage: 'ara', audioLanguage: null, seekTimeDuration: 20000, hideSpoilers: false }));
        expect(read('profile').settings).toEqual({ ...settings, subtitlesSize: 150, secondaryAudioLanguage: 'ara', audioLanguage: null, seekTimeDuration: 20000, hideSpoilers: false });
    });

    it('leaves nothing behind for an episode with a strange name', () => {
        const { applyNews, toKey } = open({ profile: { auth: null, settings: SETTINGS } });
        applyNews(Object.fromEntries(['__proto__', 'toString', 'constructor'].map((name) => [toKey('guest', 'place', 'tt1', name), { value: null, at: 60 }])));
        expect(read('watch-progress:guest:tt1')).toBe(null);
    });

    describe('about a series', () => {
        const SHOW = { ...FILM, _id: 'tt9', type: 'series', name: 'Show' };
        // As the core wrote them before it knew the episodes: the last one, how many, and which.
        const marks = (last) => `${last}:3:eJxjZgAAABgACA==`;
        const show = (state) => ({ ...SHOW, state });
        const meet = (mine, theirs, episodes = []) => {
            const { applyNews, readLocal, toKey } = open({ library: { uid: null, items: { tt9: show(mine) } }, profile: { auth: null, settings: SETTINGS } });
            applyNews({
                [toKey('guest', 'title', 'tt9')]: { value: JSON.stringify({ ...show(theirs), _mtime: '2026-12-27T10:00:00Z' }), at: 60 },
                ...Object.fromEntries(episodes.map((id) => [toKey('guest', 'episode', 'tt9', id), { value: '1', at: 60 }])),
            });
            const [, value] = Object.entries(readLocal()).find(([key]) => JSON.parse(key)[1] === 'title');
            expect(value.at).toBe(Date.parse('2026-12-27T10:00:00Z'));
            return read('library').items.tt9.state;
        };

        it('keeps the marks that wait for the core next to the episodes of another device', () => {
            const state = meet({ watched: marks('tt9:1:3') }, { watchedVideos: [] }, ['tt9:1:5']);
            expect(state.watchedVideos).toEqual([['tt9:1:', 5, 5]]);
            expect(state.otherMarks).toEqual([marks('tt9:1:3')]);
        });

        it('keeps the marks of both when neither knows the episodes', () => {
            const state = meet({ watched: marks('tt9:1:3') }, { watched: marks('tt9:1:4') });
            expect([state.watched, state.otherMarks]).toEqual([marks('tt9:1:4'), [marks('tt9:1:3')]]);
        });

        it('has every episode of a long one at once', () => {
            const long = (from, to) => Array.from({ length: to - from }, (_, index) => `tt9:1:${from + index}`);
            const before = performance.now();
            const state = meet({ watchedVideos: [['tt9:1:', 1, 5000]] }, { watchedVideos: [] }, long(5001, 10001));
            expect(state.watchedVideos).toEqual([['tt9:1:', 1, 10000]]);
            expect(performance.now() - before).toBeLessThan(1500);
        });
    });

    it('brings a person with a room, and takes one away with everything', () => {
        const saved = { profile: { auth: null, addons: [], settings: SETTINGS }, schema_version: 1, people: { selected: null, people: [{ id: 'x', name: 'Sara' }] }, 'person:x:library': {} };
        const { applyNews, toKey } = open(saved);
        applyNews({
            [toKey('device', 'person', 'x')]: { value: null, at: 60 },
            [toKey('device', 'person', 'y')]: { value: JSON.stringify({ id: 'y', name: 'Nora' }), at: 60 },
            [toKey('device', 'person', 'z')]: { value: JSON.stringify({ id: 'other', name: 'No' }), at: 60 },
            [toKey('person:y:guest', 'entry', 'custom-themes')]: { value: '{"selected":"noir-sea"}', at: 60 },
        });
        expect(read('people').people.map(({ name }) => name)).toEqual(['Nora']);
        expect(localStorage.getItem('person:x:library')).toBe(null);
        expect(read('person:y:custom-themes').selected).toBe('noir-sea');
        expect(read('person:y:profile').settings.interfaceLanguage).toBe('ar-AR');
    });

    it('leaves the library of an account when its sign-in cannot be read', () => {
        const library = { uid: 'me', items: { tt1: FILM } };
        const { applyNews, toKey } = open({ library, profile: null });
        applyNews({ [toKey('guest', 'title', 'tt2')]: { value: JSON.stringify({ ...FILM, _id: 'tt2' }), at: 60 } });
        expect(read('library')).toEqual(library);
    });

    it('keeps the places of a guest away from an account in the room of the same person', () => {
        const { applyNews, readLocal, toKey } = open({
            people: { selected: null, people: [{ id: 'x', name: 'Sara' }] },
            'person:x:profile': { auth: { user: { _id: 'me' } }, settings: SETTINGS },
        });
        applyNews({ [toKey('person:x:guest', 'place', 'tt1', 'tt1')]: { value: JSON.stringify(PLACE), at: 60 } });
        expect(Object.keys(localStorage).filter((key) => key.includes('watch-progress'))).toEqual([]);
        expect(Object.keys(readLocal()).every((key) => ['device', 'guest', 'person:x:account:me'].includes(JSON.parse(key)[0]))).toBe(true);
    });

    it('takes the newest films when there are too many', () => {
        const old = Object.fromEntries(Array.from({ length: 300 }, (_, index) => [`watch-progress:guest:old${index}`, { a: { ...PLACE, updated: 100 + index } }]));
        const { applyNews, toKey } = open(old);
        applyNews({
            [toKey('guest', 'place', 'new', 'a')]: { value: JSON.stringify({ ...PLACE, updated: 1000 }), at: 1000 },
            [toKey('guest', 'place', 'older', 'a')]: { value: JSON.stringify({ ...PLACE, updated: 1 }), at: 1 },
        });
        const titles = Object.keys(localStorage).filter((key) => key.startsWith('watch-progress:guest:'));
        expect(titles).toHaveLength(300);
        expect(titles).toContain('watch-progress:guest:new');
        expect(titles).not.toContain('watch-progress:guest:older');
        expect(titles).not.toContain('watch-progress:guest:old0');
    });
});
