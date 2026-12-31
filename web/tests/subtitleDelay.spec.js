// Copyright (C) 2026 The Noir Authors

const loadSource = require('./loadSource');

const storage = new Map();
global.localStorage = {
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => { storage.set(key, value); },
};

const { readDelay, saveDelay } = loadSource('src/common/SubtitleSync/delays.ts');
const { getFile } = loadSource('src/routes/Player/subtitleSync.ts');

describe('the delay set by hand', () => {
    beforeEach(() => storage.clear());

    it('comes back for the same file and the same subtitle', () => {
        saveDelay('film', 'arabic', -1500);
        expect(readDelay('film', 'arabic')).toBe(-1500);
    });

    it('starts from zero on another subtitle, and comes back with the first one', () => {
        saveDelay('film', 'arabic', -1500);
        expect(readDelay('film', 'english')).toBe(0);
        saveDelay('film', 'english', 300);
        saveDelay('film', 'english', 0);
        expect(readDelay('film', 'english')).toBe(0);
        expect(readDelay('film', 'arabic')).toBe(-1500);
    });

    it('does not move to another episode', () => {
        saveDelay('episode 1', 'arabic', 800);
        expect(readDelay('episode 2', 'arabic')).toBe(0);
        expect(readDelay('episode 1', 'arabic')).toBe(800);
    });

    it('keeps the last hundred', () => {
        for (let i = 0; i < 101; i++) saveDelay(`file ${i}`, 'arabic', 100);
        expect(readDelay('file 0', 'arabic')).toBe(0);
        expect(readDelay('file 100', 'arabic')).toBe(100);
    });

    it('survives broken saved data', () => {
        storage.set('subtitleDelays', '{not json');
        expect(readDelay('film', 'arabic')).toBe(0);
        storage.set('subtitleDelays', JSON.stringify([{ file: 'film', track: 'arabic', delay: 'soon' }]));
        expect(readDelay('film', 'arabic')).toBe(0);
    });

    it('knows the delays of the first versions, and keeps no address', () => {
        const film = 'https://example.com/KEY/film.mkv';
        storage.set('subtitleDelays', JSON.stringify([{ file: film, track: 'https://example.com/KEY/manifest.json_1', delay: 700 }]));
        expect(readDelay(film, 'https://example.com/KEY/manifest.json_1')).toBe(700);
        saveDelay(film, 'https://example.com/KEY/manifest.json_2', 300);
        expect(readDelay(film, 'https://example.com/KEY/manifest.json_1')).toBe(700);
        expect(storage.get('subtitleDelays')).not.toMatch(/KEY|example/);
    });
});

describe('the file a timing belongs to', () => {
    it('is the hash and size of the video when the server knows them', () => {
        expect(getFile({ hash: 'abc', size: 10 }, { infoHash: 'x', fileIdx: 1 })).toBe('abc:10');
    });

    it('is the torrent and its file before that', () => {
        expect(getFile(null, { infoHash: 'x', fileIdx: 1 })).toBe('x:1');
        expect(getFile(null, { infoHash: 'x', behaviorHints: { filename: 'episode 2.mkv' } })).toBe('x:episode 2.mkv');
        expect(getFile(null, undefined)).toBe(null);
    });

    it('is a short name for an address, because that can have a key in it', () => {
        const name = getFile({ hash: null, size: null }, { url: 'https://a/KEY/b.mkv' });
        expect(name).toMatch(/^[0-9a-z]{6,11}$/);
        expect(getFile(null, { url: 'https://a/KEY/b.mkv' })).toBe(name);
        expect(getFile(null, { url: 'https://a/KEY/c.mkv' })).not.toBe(name);
    });
});
