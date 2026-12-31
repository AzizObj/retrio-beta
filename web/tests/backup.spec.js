// Copyright (C) 2026 The Noir Authors

/* global beforeEach, describe, expect, it */

const loadSource = require('./loadSource');

// What the page has outside of a test.
const storage = new Map();
let room = Infinity;
global.window = { addEventListener: () => undefined };
global.localStorage = new Proxy({
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => {
        if (value.length > room) throw new Error('QuotaExceededError');
        storage.set(key, value);
    },
    removeItem: (key) => { storage.delete(key); },
}, {
    ownKeys: () => [...storage.keys()],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
});

const { createBackup, joinSettings, readBackup, restoreEntries } = loadSource('src/common/Backup/backup.ts');
const { readDelay, readTiming } = loadSource('src/common/SubtitleSync/index.ts');

const place = (updated, change) => ({ time: 1000, duration: 5000, credits: null, updated, link: '#/player/a', size: 700, label: 'S1 E1', watched: false, reached: 0, checked: false, judged: false, ...change });

beforeEach(() => {
    storage.clear();
    room = Infinity;
});

describe('the backup of this device', () => {
    it('comes back as it was saved', () => {
        storage.set('custom-interface', '{"layout":"dock"}');
        storage.set('custom-avatar:me', 'data:image/webp;base64,AAAA');
        const data = Uint8Array.from({ length: 70000 }, (_, index) => index % 256);
        const backup = readBackup(createBackup({ subtitlesSize: 100 }, [{ id: 'custom-1', family: 'A', fullName: 'A Bold', data: data.buffer }]));

        expect(backup.settings).toEqual({ subtitlesSize: 100 });
        expect(backup.entries).toEqual({ 'custom-interface': '{"layout":"dock"}', 'custom-avatar:me': 'data:image/webp;base64,AAAA' });
        expect(backup.fonts.map(({ fullName }) => fullName)).toEqual(['A Bold']);
        expect(new Uint8Array(backup.fonts[0].data)).toEqual(data);
    });

    it('never has the sign-in, a key or the address of an add-on, a source or the server', () => {
        storage.set('profile', '{"auth":{"key":"SECRET-1"},"addons":[{"transportUrl":"https://example.com/SECRET-6/manifest.json"}]}');
        storage.set('mdblist-key', 'SECRET2SECRET2SECRET2');
        storage.set('streams', '{"uid":null,"items":["SECRET-3"]}');
        storage.set('watch-progress:guest:tt1', JSON.stringify({ 'tt1:1:1': place(1, { link: '#/player/SECRET-7', checked: true }) }));
        // The first versions kept these with the address of the source and of the add-on.
        const subtitle = { file: 'https://example.com/SECRET-8/film.mkv', track: 'https://example.com/SECRET-9/manifest.json_1' };
        storage.set('subtitleSegments', JSON.stringify([{ ...subtitle, segments: [] }]));
        storage.set('subtitleDelays', JSON.stringify([{ ...subtitle, delay: 500 }]));
        const text = createBackup({ streamingServerUrl: 'http://SECRET-4', remoteHttps: 'SECRET-5', interfaceLanguage: 'ara' }, []);
        expect(text).not.toMatch(/SECRET/);
        expect(text).toMatch(/interfaceLanguage/);
        const { entries } = readBackup(text);
        expect(JSON.parse(entries['watch-progress:guest:tt1'])['tt1:1:1']).toEqual(place(1, { link: null, size: null }));
        restoreEntries(entries);
        expect(readDelay(subtitle.file, subtitle.track)).toBe(500);
        expect(readTiming(subtitle.file, subtitle.track)).toEqual([]);
    });

    it('has the library, without the titles that somebody took out of it', () => {
        const title = (id, change) => ({ _id: id, _mtime: '2026-12-20T10:00:00Z', name: id, removed: false, temp: false, state: {}, behaviorHints: {}, ...change });
        const items = { kept: title('kept'), gone: title('gone', { removed: true }), started: title('started', { removed: true, temp: true }) };
        storage.set('library_recent', JSON.stringify({ uid: null, items }));
        const { library } = readBackup(createBackup({}, []));
        expect(library).toEqual({ kept: items.kept, started: items.started });
    });

    it('has no address of a catalog on Home, and leaves the choice of this device', () => {
        const catalogs = (address) => [{ base: address, path: { resource: 'catalog', type: 'movie', id: 'top', extra: [] } }];
        const spotlight = { enabled: false, showCatalogRows: true, catalogs: catalogs('https://example.com/SECRET-1/manifest.json') };
        const text = createBackup({ boardSpotlight: spotlight }, []);
        expect(text).not.toMatch(/SECRET/);
        const here = { boardSpotlight: { enabled: true, showCatalogRows: false, catalogs: catalogs('https://here.example.com/manifest.json') } };
        const expected = { boardSpotlight: { enabled: false, showCatalogRows: true, catalogs: here.boardSpotlight.catalogs } };
        expect(joinSettings(here, readBackup(text).settings)).toEqual(expected);
        // The first files still have them.
        expect(joinSettings(here, { boardSpotlight: spotlight })).toEqual(expected);
    });

    it('has no key that is in the address of a poster', () => {
        const title = (id, poster) => ({ _id: id, _mtime: '2026-12-20T10:00:00Z', name: id, removed: false, temp: false, state: {}, poster });
        const open = 'https://image.tmdb.org/t/p/w500/a.jpg';
        const items = {
            tt1: title('tt1', open),
            tt2: title('tt2', 'https://api.example.com/SECRET-1/imdb/poster-default/tt2.jpg'),
            tt3: title('tt3', 'https://image.tmdb.org/t/p/w500/a.jpg?key=SECRET-2'),
            'kitsu:4': title('kitsu:4', 'https://SECRET-3@media.kitsu.io/4.jpg'),
            tt5: title('tt5', 'SECRET-4'),
            tt6: title('tt6', null),
        };
        storage.set('library', JSON.stringify({ uid: null, items }));
        const text = createBackup({}, []);
        expect(text).not.toMatch(/SECRET/);
        const { library } = readBackup(text);
        // The app finds the poster of a title without one by itself.
        expect(Object.values(library).map(({ poster }) => poster)).toEqual([open, null, null, null, null, null]);
    });

    it('has nothing that an add-on says about a title but what the app knows', () => {
        const known = { isLive: true, defaultVideoId: 'tt1', featuredVideoId: null, hasScheduledVideos: true };
        const title = (id, behaviorHints) => ({ _id: id, _mtime: '2026-12-20T10:00:00Z', name: id, removed: false, temp: false, state: {}, behaviorHints });
        const items = {
            tt1: title('tt1', { ...known, configUrl: 'https://api.example.com/SECRET-1/configure', more: { token: 'SECRET-2' } }),
            tt2: title('tt2', 'SECRET-3'),
        };
        storage.set('library', JSON.stringify({ uid: null, items }));
        const text = createBackup({}, []);
        expect(text).not.toMatch(/SECRET/);
        expect(Object.values(readBackup(text).library).map(({ behaviorHints }) => behaviorHints)).toEqual([known, {}]);
    });

    it('refuses a file that is something else', () => {
        for (const text of ['', 'null', '[]', '{}', 'not json', '{"app":"other","version":1}', '{"app":"noir"}', '{"app":"noir","version":2}']) {
            expect(readBackup(text)).toBe(null);
        }
        expect(readBackup('{"app":"noir","version":1}')).toEqual({ settings: {}, entries: {}, library: {}, fonts: [] });
    });

    it('leaves out what does not belong in it', () => {
        const entries = { profile: '{}', 'mdblist-key': 'a', 'custom-themes': 5, 'custom-avatar:me': 'https://example.com/a.png', animeUpscaler: 'bold' };
        const { entries: kept, fonts } = readBackup(JSON.stringify({ app: 'noir', version: 1, entries, fonts: [null, { fullName: 'A' }] }));
        expect(kept).toEqual({ animeUpscaler: 'bold' });
        expect(fonts).toEqual([]);
    });
});

describe('restoring a backup', () => {
    it('changes only the settings that the app has, with values of the same kind', () => {
        const current = { subtitlesSize: 100, subtitlesBold: false, playerType: null, streamingServerUrl: 'here', profileLockTimeout: 5 };
        const saved = { subtitlesSize: 150, subtitlesBold: 'yes', playerType: 'vlc', streamingServerUrl: 'there', profileLockTimeout: null, unknown: 1 };
        expect(joinSettings(current, saved)).toEqual({ ...current, subtitlesSize: 150, playerType: 'vlc' });
    });

    it('keeps the newer place of every episode', () => {
        const key = 'watch-progress:me:show';
        storage.set(key, JSON.stringify({ a: place(20), b: place(10) }));
        restoreEntries({ [key]: JSON.stringify({ a: place(10, { time: 1 }), b: place(20, { time: 2 }), c: place(5, { time: 3 }) }) });
        const times = Object.entries(JSON.parse(storage.get(key))).map(([id, { time }]) => [id, time]);
        expect(Object.fromEntries(times)).toEqual({ a: 1000, b: 2, c: 3 });
    });

    it('never makes a button of a link that runs something', () => {
        const key = 'watch-progress:me:show';
        restoreEntries({ [key]: JSON.stringify({ a: place(1, { link: 'javascript:alert(1)', label: { a: 1 } }) }) });
        expect(JSON.parse(storage.get(key)).a).toMatchObject({ time: 1000, link: null, label: null });
    });

    it('puts everything back when the storage is full', () => {
        storage.set('animeUpscaler', 'natural');
        room = 10;
        expect(() => restoreEntries({ animeUpscaler: 'bold', subtitleDelays: '["more than there is room for"]' })).toThrow();
        expect(Object.fromEntries(storage)).toEqual({ animeUpscaler: 'natural' });
    });
});
