// Copyright (C) 2026 The Noir Authors

const loadSource = require('./loadSource');

const SERVER = 'http://127.0.0.1:11470/';
const HASH = 'a'.repeat(40);
const EPISODE = { season: 2, episode: 5, deepLinks: { player: '#/player/x' } };
const MINUTE = 60 * 1000;

const { isTimeForNext, getAddress } = loadSource('src/routes/Player/nextFilm.ts');

describe('the next episode', () => {
    it('gets ready in the last minute, when nothing of this one is left to load', () => {
        const at = (time, buffered) => isTimeForNext({ time, duration: 40 * MINUTE, buffered }, false);
        expect(at(39.5 * MINUTE, 40 * MINUTE)).toBe(true);
        expect(at(38 * MINUTE, 40 * MINUTE)).toBe(false);
        expect(at(39.5 * MINUTE, 39.8 * MINUTE)).toBe(false);
        expect(at(null, 40 * MINUTE)).toBe(false);
        expect(isTimeForNext({ time: 10, duration: null, buffered: null }, true)).toBe(false);
    });

    it('gets ready earlier when the viewer sees already that it comes', () => {
        const place = { time: 37 * MINUTE, duration: 40 * MINUTE, buffered: 40 * MINUTE };
        expect(isTimeForNext(place, true)).toBe(true);
        expect(isTimeForNext({ ...place, buffered: 38 * MINUTE }, true)).toBe(false);
    });

    it('knows the address of a link and of a torrent', async () => {
        expect(await getAddress({ url: 'https://a.example/film.mkv' }, EPISODE, null)).toBe('https://a.example/film.mkv');
        expect(await getAddress({ infoHash: HASH, fileIdx: 3 }, EPISODE, SERVER)).toBe(`${SERVER}${HASH}/3`);
        expect(await getAddress({ infoHash: HASH, fileIdx: 3 }, EPISODE, null)).toBe(null);
    });

    it('leaves out a film that is asked for with the headers of its add-on', async () => {
        const stream = { url: 'https://a.example/film.mkv', behaviorHints: { proxyHeaders: { request: { Referer: 'https://a.example' } } } };
        expect(await getAddress(stream, EPISODE, SERVER)).toBe(null);
    });
});
