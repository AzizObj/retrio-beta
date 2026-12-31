// Copyright (C) 2026 The Noir Authors

/* global describe, test, expect, beforeEach */

const loadSource = require('./loadSource');

const load = (stored) => {
    const kept = new Map(stored !== undefined ? [['series-sources', stored]] : []);
    const room = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key), keys: () => Array.from(kept.keys()) };
    return { kept, ...loadSource('src/common/SourceChoice/seriesSource.ts', { '../People/room': { room } }) };
};
const release = (pack, more) => ({ addon: 'an.addon', quality: '1080p', release: 'BluRay', pack, ...more });

describe('the source that somebody took for a series', () => {
    let store;
    beforeEach(() => {
        store = load();
    });

    test('is kept, and is there the next time', () => {
        expect(store.getSeriesSource('tt1')).toBe(null);
        store.rememberSeriesSource('tt1', release('show # grp'), null);
        const expected = { ...release('show # grp'), left: [] };
        expect(store.getSeriesSource('tt1')).toEqual(expected);
        expect(load(store.kept.get('series-sources')).getSeriesSource('tt1')).toEqual(expected);
        expect(store.getSeriesSource('tt2')).toBe(null);
        expect(store.getSeriesSource(undefined)).toBe(null);
        expect(store.getSeriesSource('constructor')).toBe(null);
    });

    test('keeps nothing but what describes it', () => {
        store.rememberSeriesSource('tt1', { ...release('show # grp'), url: 'https://a.example/secret-key/film.mkv' }, null);
        expect(store.kept.get('series-sources')).not.toContain('secret-key');
    });

    test('knows the ones that were left soon, until somebody takes them again', () => {
        store.rememberSeriesSource('tt1', release('good'), 'bad');
        store.rememberSeriesSource('tt1', release('better'), null);
        expect(store.getSeriesSource('tt1').left).toEqual(['bad']);
        store.rememberSeriesSource('tt1', release('bad'), 'better');
        expect(store.getSeriesSource('tt1').left).toEqual(['better']);
    });

    test('tells whoever shows it', () => {
        let told = 0;
        const stop = store.subscribeToSeriesSources(() => told++);
        store.rememberSeriesSource('tt1', release('one'), null);
        stop();
        store.rememberSeriesSource('tt1', release('two'), null);
        expect(told).toBe(1);
    });

    test('makes room for new ones, and the oldest goes first', () => {
        for (let number = 0; number < 305; number++) store.rememberSeriesSource(`tt${number}`, release('one'), null);
        expect(Object.keys(JSON.parse(store.kept.get('series-sources')))).toHaveLength(300);
        expect(store.getSeriesSource('tt4')).toBe(null);
        expect(store.getSeriesSource('tt304')).not.toBe(null);
    });

    test('reads anything that is stored without falling over', () => {
        for (const stored of ['', '{', 'null', '[]', '3', '{"tt1":null}', '{"tt1":[1]}']) expect(load(stored).getSeriesSource('tt1')).toBe(null);
        expect(load('{"tt1":{"addon":3,"quality":"1080p","left":"x"}}').getSeriesSource('tt1'))
            .toEqual({ addon: null, quality: '1080p', release: null, pack: null, left: [] });
    });

    test('belongs to one account, and goes when that signs out', () => {
        store.rememberSeriesSource('tt1', release('guest'), null);
        store.setSeriesAccount('one');
        expect(store.getSeriesSource('tt1')).toBe(null);
        store.rememberSeriesSource('tt1', release('mine'), null);
        store.setSeriesAccount('two');
        expect(store.getSeriesSource('tt1')).toBe(null);
        store.setSeriesAccount('one');
        expect(store.getSeriesSource('tt1').pack).toBe('mine');
        store.setSeriesAccount(null);
        expect(store.getSeriesSource('tt1').pack).toBe('guest');
        expect(Array.from(store.kept.keys())).toEqual(['series-sources']);
    });

    test('comes along from an account, and the one of the account wins', () => {
        const [here, there] = ['here', 'there'].map((pack) => ({ addon: null, quality: '1080p', release: null, pack, left: [] }));
        const both = JSON.parse(store.joinSeriesSources(JSON.stringify({ tt1: here, tt2: here }), JSON.stringify({ tt2: there, tt3: there })));
        expect(Object.entries(both).map(([id, { pack }]) => [id, pack])).toEqual([['tt1', 'here'], ['tt2', 'there'], ['tt3', 'there']]);
        expect(JSON.parse(store.joinSeriesSources(null, 'not a list'))).toEqual({});
    });

    test('is read when somebody asks, because the start of the app can still bring it', () => {
        store.kept.set('series-sources', JSON.stringify({ tt1: release('brought') }));
        expect(store.getSeriesSource('tt1').pack).toBe('brought');
    });

    test('is remembered until the app closes when the storage is full', () => {
        const room = { getItem: () => null, setItem: () => { throw new Error('full'); } };
        const { getSeriesSource, rememberSeriesSource } = loadSource('src/common/SourceChoice/seriesSource.ts', { '../People/room': { room } });
        const { error } = console;
        console.error = () => {};
        rememberSeriesSource('tt1', release('one'), null);
        console.error = error;
        expect(getSeriesSource('tt1').pack).toBe('one');
    });
});

describe('a source that somebody takes by hand', () => {
    const { forgetSources, getOpenedSoon, getStart, keepPicked, rememberOpened, rememberPicked, rememberStart } = loadSource('src/routes/Details/Streams/openedSource.ts');
    const [one, two] = [{ url: 'https://film/one' }, { url: 'https://film/two' }];

    test('counts when it plays, and only once', () => {
        let kept = 0;
        rememberPicked('tt1:1:1', one, () => kept++);
        keepPicked('tt1:1:2', one);
        expect(kept).toBe(0);
        keepPicked('tt1:1:1', one);
        keepPicked('tt1:1:1', one);
        expect(kept).toBe(1);
    });

    test('is forgotten when somebody else uses the app', () => {
        let kept = 0;
        rememberPicked('tt1:1:1', one, () => kept++);
        rememberOpened('tt1:1:1', one);
        expect(getOpenedSoon('tt1:1:1')).toBe(one);
        forgetSources();
        keepPicked('tt1:1:1', one);
        expect([kept, getOpenedSoon('tt1:1:1')]).toEqual([0, null]);
    });

    test('says how it begins only to the link that it is about', () => {
        const how = { isChecked: true, leaves: null, offersPlace: false, note: null };
        rememberStart('tt1:1:1', how);
        expect(getStart('tt1:1:2', '#/player/a')).toBe(null);
        expect(getStart('tt1:1:1', '#/player/a')).toBe(how);
        expect(getStart('tt1:1:1', '#/player/a')).toBe(how);
        // The same episode from the page of the downloads, for example.
        expect(getStart('tt1:1:1', '#/player/b')).toBe(null);
        rememberStart('tt1:1:1', how, '#/player/b');
        expect(getStart('tt1:1:1', '#/player/a')).toBe(null);
        expect(getStart('tt1:1:1', '#/player/b')).toBe(how);
        rememberStart('tt1:1:1', null);
        expect(getStart('tt1:1:1', '#/player/b')).toBe(null);
    });

    test('says it again when the page loads again under the player, and never by its link', () => {
        const how = { isChecked: true, leaves: { link: '#/player/old' }, offersPlace: true, note: null };
        const state = { idx: 3, key: 'k', usr: { isNewLink: true } };
        global.window = { location: { hash: '#/player/a?forceTranscoding=1' }, history: { state, replaceState(next) {
            this.state = next;
        } } };
        // A new copy of the file each time, as after a reload.
        const load = () => loadSource('src/routes/Details/Streams/openedSource.ts', {});
        load().keepStart(how);
        expect(window.history.state).toMatchObject({ idx: 3, key: 'k', usr: { isNewLink: true, start: { isChecked: true, leavesPlace: true } } });
        expect(JSON.stringify(window.history.state)).not.toContain('#/player');
        const again = load();
        again.restoreStart('tt1:1:1', '#/player/a', '#/player/old');
        expect(again.getStart('tt1:1:1', '#/player/a')).toEqual(how);
        // Only the source that played then, and only once.
        const other = load();
        other.restoreStart('tt1:1:1', '#/player/b', '#/player/old');
        other.restoreStart('tt1:1:1', '#/player/a', '#/player/old');
        expect(other.getStart('tt1:1:1', '#/player/a')).toBe(null);
        delete global.window;
    });

    test('is not mistaken for another one that says nothing about itself', () => {
        let kept = 0;
        rememberPicked('tt1:1:1', { ytId: 'one' }, () => kept++);
        keepPicked('tt1:1:1', { ytId: 'two' });
        expect(kept).toBe(0);
    });

    test('counts with a new link to the same file too', () => {
        let kept = 0;
        const withFile = (url) => ({ url, behaviorHints: { filename: 'Show.S01E01.1080p.mkv' } });
        rememberPicked('tt1:1:1', withFile('https://film/old'), () => kept++);
        keepPicked('tt1:1:1', withFile('https://film/new'));
        expect(kept).toBe(1);
    });

    test('does not count when the app had to go on with another one', () => {
        let kept = 0;
        rememberPicked('tt1:1:1', one, () => kept++);
        keepPicked('tt1:1:1', two);
        keepPicked('tt1:1:1', one);
        expect(kept).toBe(0);
    });
});
