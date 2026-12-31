// Copyright (C) 2026 The Noir Authors

/* global afterEach, describe, it, expect, jest */

const loadSource = require('./loadSource');

const storage = new Map();
global.localStorage = {
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => { storage.set(key, value); },
    removeItem: (key) => { storage.delete(key); },
};

const { default: fetchAddonMeta, serves, readMeta, fillIn, knownAddonMeta } = loadSource('src/common/addonMeta.ts');
const { default: getAddonUrl } = loadSource('src/common/addonUrl.ts');

const CINEMETA = {
    transportUrl: 'https://v3-cinemeta.strem.io/manifest.json',
    manifest: { types: ['movie', 'series'], idPrefixes: ['tt'], resources: ['catalog', 'meta', 'addon_catalog'] },
};

const KITSU = {
    transportUrl: 'https://anime-kitsu.strem.fun/manifest.json',
    manifest: { types: ['anime', 'movie', 'series'], resources: ['catalog', { name: 'meta', types: ['anime', 'movie', 'series'], idPrefixes: ['kitsu', 'mal'] }] },
};

const STREAMS = {
    transportUrl: 'https://streams.example/manifest.json',
    manifest: { types: ['movie', 'series'], idPrefixes: ['tt'], resources: [{ name: 'stream', types: ['movie', 'series'] }] },
};

describe('the addon that gives the details of a title', () => {
    it('has the meta resource for its type and its kind of id', () => {
        expect(serves(CINEMETA, 'meta', 'series', 'tt0386676')).toBe(true);
        expect(serves(CINEMETA, 'meta', 'series', 'kitsu:11469')).toBe(false);
        expect(serves(CINEMETA, 'meta', 'tv', 'tt0386676')).toBe(false);
        expect(serves(KITSU, 'meta', 'series', 'kitsu:11469')).toBe(true);
        expect(serves(KITSU, 'meta', 'series', 'tt0386676')).toBe(false);
        expect(serves(STREAMS, 'meta', 'series', 'tt0386676')).toBe(false);
        expect(serves({ transportUrl: 'x', manifest: {} }, 'meta', 'series', 'tt1')).toBe(false);
    });

    it('is asked at its own address, with the id written safely', () => {
        expect(getAddonUrl(KITSU.transportUrl, 'meta', 'series', 'kitsu:11469')).toBe('https://anime-kitsu.strem.fun/meta/series/kitsu%3A11469.json');
        expect(getAddonUrl('stremio://local/manifest.json', 'meta', 'series', 'tt1')).toBeNull();
        expect(getAddonUrl('https://example.com/addon', 'meta', 'series', 'tt1')).toBeNull();
    });
});

describe('our own films', () => {
    const HERE = 'http://127.0.0.1:11470/films';
    afterEach(() => {
        storage.clear();
        delete global.fetch;
    });

    it('are asked for at the engine and nowhere else', () => {
        expect(getAddonUrl(CINEMETA.transportUrl, 'meta', 'series', 'tt0386676')).toBeNull();
        storage.set('films-address', `${HERE}/ar/manifest.json`);
        expect(getAddonUrl(CINEMETA.transportUrl, 'meta', 'series', 'tt0386676')).toBe(`${HERE}/ar/meta/series/tt0386676.json`);
    });

    it('tell about a title in the language of the app, also after it changed', async () => {
        global.fetch = jest.fn(async (address) => ({ ok: true, json: async () => ({ meta: { type: 'movie', description: address.includes('/ar/') ? 'عائلة' : 'A family' } }) }));
        const ask = async () => (await fetchAddonMeta([CINEMETA], 'movie', 'tt1')).description;
        storage.set('films-address', `${HERE}/ar/manifest.json`);
        expect([await ask(), await ask()]).toEqual(['عائلة', 'عائلة']);
        storage.set('films-address', `${HERE}/en/manifest.json`);
        expect(knownAddonMeta('movie', 'tt1')).toBeNull();
        expect(await ask()).toBe('A family');
        expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('have their genres in a field of their own', () => {
        const share = { name: 'The Office', category: 'share', url: 'https://www.themoviedb.org/tv/2316' };
        const genre = { name: 'Drama', category: 'Genres', url: 'https://a.test/drama' };
        expect(readMeta({ meta: { type: 'series', genres: ['Sci-Fi', '', 7], links: [share] } }).links).toEqual([share, {
            name: 'Sci-Fi', category: 'Genres', url: 'stremio:///discover/https%3A%2F%2Fv3-cinemeta.strem.io%2Fmanifest.json/series/top?genre=Sci-Fi',
        }]);
        expect(readMeta({ meta: { type: 'series', genres: ['Comedy'], links: [genre] } }).links).toEqual([genre]);
        expect(readMeta({ meta: { type: 'series', links: [] } }).links).toBeUndefined();
    });
});

describe('the details read from an addon', () => {
    it('keep only what the card shows, in its shape', () => {
        const meta = readMeta({
            meta: {
                id: 'tt0386676',
                description: 'A mockumentary.',
                background: 'https://images.example/office.jpg',
                logo: '',
                releaseInfo: '2005–2013',
                runtime: 22,
                released: '2005-03-24T00:00:00.000Z',
                links: [{ name: '9.0', category: 'imdb', url: 'https://imdb.com/title/tt0386676' }, { name: 'broken' }],
            },
        });
        expect(meta).toEqual({
            description: 'A mockumentary.',
            logo: undefined,
            background: 'https://images.example/office.jpg',
            releaseInfo: '2005–2013',
            runtime: undefined,
            released: '2005-03-24T00:00:00.000Z',
            links: [{ name: '9.0', category: 'imdb', url: 'https://imdb.com/title/tt0386676' }],
        });
    });

    it('are none for an answer without a title', () => {
        expect(readMeta(null)).toBeNull();
        expect(readMeta({})).toBeNull();
        expect(readMeta({ meta: 'office' })).toBeNull();
    });

    it('fill only what the item of the row lacks', () => {
        const item = { id: 'tt0386676', name: 'The Office', poster: 'p.jpg', description: null, logo: 'l.png', background: null, releaseInfo: null, runtime: null, released: null, links: [] };
        const filled = fillIn(item, { description: 'A mockumentary.', logo: 'other.png', background: 'b.jpg', released: '2005-03-24T00:00:00.000Z', links: [{ name: '9.0', category: 'imdb', url: 'u' }] });
        expect(filled.description).toBe('A mockumentary.');
        expect(filled.logo).toBe('l.png');
        expect(filled.background).toBe('b.jpg');
        expect(filled.released.getUTCFullYear()).toBe(2005);
        expect(filled.links).toHaveLength(1);
        expect(filled.poster).toBe('p.jpg');
        expect(fillIn(item, null)).toBe(item);
    });

    it('bring the score to a list that has only genres and people', () => {
        const genre = { name: 'Drama', category: 'Genres', url: 'g' };
        const score = { name: '8.1', category: 'imdb', url: 'https://www.imdb.com/title/tt1/' };
        const item = (links) => ({ id: 'tt1', name: 'A', links });
        expect(fillIn(item([genre]), { links: [genre, score] }).links).toEqual([genre, score]);
        // The score that a list came with stays.
        expect(fillIn(item([score]), { links: [{ ...score, name: '1.0' }] }).links).toEqual([score]);
        expect(fillIn(item([genre]), {}).links).toEqual([genre]);
        const other = { ...score, url: 'https://a.test/title/tt1/' };
        expect(fillIn(item([other]), { links: [score] }).links).toEqual([other, score]);
    });
});
