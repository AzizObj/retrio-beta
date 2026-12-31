// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, it, jest */

const HERE = 'http://127.0.0.1:11470/';

const storage = new Map();
global.localStorage = {
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => { storage.set(key, value); },
    removeItem: (key) => { storage.delete(key); },
};

// Tells the names that something about the engine changed.
let hear;
const start = (answer, engine = { base: HERE, ready: true, refused: false }) => {
    global.fetch = jest.fn(async (address) => {
        const told = await answer(address);
        return { ok: true, json: async () => 'names' in told ? told : { names: told } };
    });
    return require('./loadSource')('src/common/Films/words.ts', {
        'stremio/common/People': { room: global.localStorage },
        './engine': { getEngine: () => engine, subscribeToEngine: (listener) => { hear = listener; } },
    });
};

describe('the names of films in Arabic', () => {
    beforeEach(() => {
        storage.clear();
        jest.useFakeTimers();
    });
    afterEach(() => jest.useRealTimers());

    it('are asked for together, once, and by kind', async () => {
        const names = start((address) => address.includes('/movie/') ? { tt0068646: 'العراب' } : {});
        const heard = jest.fn();
        names.subscribeToNames(heard);
        names.wantWords({ id: 'tt0068646', type: 'movie' });
        names.wantWords({ id: 'tt0068646', type: 'movie' });
        names.wantWords({ id: 'tt0099685', type: 'movie' });
        names.wantWords({ id: 'tt0903747', type: 'series' });
        await jest.advanceTimersByTimeAsync(60);
        expect(global.fetch.mock.calls.map(([address]) => address)).toEqual([
            `${HERE}films/ar/names/movie/tt0068646,tt0099685.json`,
            `${HERE}films/ar/names/series/tt0903747.json`,
        ]);
        expect([names.getOwnName('tt0068646'), names.getOwnName('tt0099685')]).toEqual(['العراب', null]);
        expect(heard).toHaveBeenCalled();
    });

    it('come with the poster and the words of the title', async () => {
        const poster = 'https://image.tmdb.org/t/p/w500/ar.jpg';
        const words = start(() => ({
            names: { tt0068646: 'العراب' },
            posters: { tt0068646: poster, tt0099685: 'https://example.com/t/p/w500/ar.jpg', tt0111161: 7 },
            texts: { tt0068646: 'عائلة', tt0137523: 'نادي' },
        }));
        ['tt0068646', 'tt0099685', 'tt0111161', 'tt0137523'].forEach((id) => words.wantWords({ id, type: 'movie' }));
        await jest.advanceTimersByTimeAsync(60);
        expect([words.getOwnPoster('tt0068646'), words.getOwnText('tt0068646')]).toEqual([poster, 'عائلة']);
        expect([words.getOwnPoster('tt0099685'), words.getOwnPoster('tt0111161')]).toEqual([null, null]);
        expect([words.getOwnName('tt0137523'), words.getOwnText('tt0137523')]).toEqual([null, 'نادي']);
    });

    it('keep a card waiting for a moment, and never for long', async () => {
        const title = { id: 'tt0068646', type: 'movie' };
        let answer;
        const words = start(() => new Promise((resolve) => { answer = resolve; }));
        expect([words.isAwaited(title), words.isAwaited({ id: 'kitsu:1', type: 'series' }), words.isAwaited({ id: 'tt0068646', type: 'channel' })]).toEqual([true, false, false]);
        words.wantWords(title);
        await jest.advanceTimersByTimeAsync(1000);
        expect(words.isAwaited(title)).toBe(true);
        await jest.advanceTimersByTimeAsync(300);
        expect(words.isAwaited(title)).toBe(false);
        // What comes later is shown all the same.
        const heard = jest.fn();
        words.subscribeToNames(heard);
        answer({ names: { tt0068646: 'العراب' } });
        await jest.advanceTimersByTimeAsync(1);
        expect(words.getOwnName('tt0068646')).toBe('العراب');
        expect(heard).toHaveBeenCalled();
    });

    it('keep nothing waiting for an engine that does not start', async () => {
        const words = start(() => ({}), null);
        expect(words.isEngineAwaited()).toBe(true);
        await jest.advanceTimersByTimeAsync(3000);
        expect(words.isEngineAwaited()).toBe(false);
    });

    it('that did not come in time are asked for again, further and further apart, and not for ever', async () => {
        const names = start(() => ({ names: {}, missed: ['tt0068646', 'tt0099685'] }));
        names.wantWords({ id: 'tt0068646', type: 'movie' });
        names.wantWords({ id: 'tt0099685', type: 'movie' });
        const asked = [];
        for (const minutes of [1, 1, 5, 12, 60]) {
            await jest.advanceTimersByTimeAsync(minutes * 60 * 1000);
            asked.push(global.fetch.mock.calls.length);
        }
        // All of them in one question every time.
        expect(asked).toEqual([2, 3, 4, 5, 5]);
    });

    it('that were missed come when TMDB can be reached again', async () => {
        for (const away of [() => ({ names: {}, missed: ['tt0068646'] }), () => { throw new Error('No way'); }]) {
            let answer = away;
            const names = start(() => answer());
            names.wantWords({ id: 'tt0068646', type: 'movie' });
            names.wantWords({ id: 'tt0099685', type: 'movie' });
            await jest.advanceTimersByTimeAsync(5 * 60 * 1000);
            expect(names.getOwnName('tt0068646')).toBeNull();
            answer = () => ({ names: { tt0068646: 'العراب' }, missed: [] });
            const before = global.fetch.mock.calls.length;
            hear();
            await jest.advanceTimersByTimeAsync(60);
            expect(names.getOwnName('tt0068646')).toBe('العراب');
            // And nobody asks for what is not missed.
            hear();
            await jest.advanceTimersByTimeAsync(5 * 60 * 1000);
            expect(global.fetch.mock.calls.length - before).toBe(1);
        }
    });

    it('that nobody knew are not asked for at every turn of a page', async () => {
        const names = start(() => ({}));
        for (let turn = 0; turn < 20; turn++) {
            names.wantWords({ id: 'tt0068646', type: 'movie' });
            await jest.advanceTimersByTimeAsync(9 * 1000);
        }
        expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('that nobody knew are asked for again by a page that is opened later', async () => {
        let answer = { names: {}, missed: [] };
        const names = start(() => answer);
        names.wantWords({ id: 'tt0068646', type: 'movie' });
        await jest.advanceTimersByTimeAsync(40 * 60 * 1000);
        expect(global.fetch).toHaveBeenCalledTimes(1);
        answer = { tt0068646: 'العراب' };
        names.wantWords({ id: 'tt0068646', type: 'movie' });
        await jest.advanceTimersByTimeAsync(100);
        expect(names.getOwnName('tt0068646')).toBe('العراب');
    });

    it('are not asked for what TMDB cannot know, nor without a key', async () => {
        const names = start(() => ({}));
        for (const title of [{ id: 'kitsu:1', type: 'series' }, { id: 'tt0068646', type: 'channel' }, { id: 'tt1/../key', type: 'movie' }, { id: '', type: '' }]) names.wantWords(title);
        await jest.advanceTimersByTimeAsync(60 * 1000);
        expect(global.fetch).not.toHaveBeenCalled();

        const locked = start(() => ({}), { base: HERE, ready: false, refused: false });
        locked.wantWords({ id: 'tt0068646', type: 'movie' });
        await jest.advanceTimersByTimeAsync(60 * 1000);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('come in English for a title that has no poster of its own, next to the others', async () => {
        const [arabic, english] = ['https://image.tmdb.org/t/p/w500/ar.jpg', 'https://image.tmdb.org/t/p/w500/en.jpg'];
        const words = start((address) => ({ names: { tt0068646: 'x' }, posters: { tt0068646: address.includes('/ar/') ? arabic : english } }));
        const title = { id: 'tt0068646', type: 'movie' };
        words.wantWords(title);
        words.wantWords({ ...title, language: 'en' });
        words.wantWords({ ...title, language: 'en' });
        await jest.advanceTimersByTimeAsync(60);
        expect(global.fetch.mock.calls.map(([address]) => address)).toEqual([`${HERE}films/ar/names/movie/tt0068646.json`, `${HERE}films/en/names/movie/tt0068646.json`]);
        expect([words.getOwnPoster(title.id), words.getEnglishPoster(title.id)]).toEqual([arabic, english]);
        expect([words.isAwaited(title), words.isAwaited({ ...title, language: 'en' })]).toEqual([false, false]);
    });

    it('are a choice of the person, and off at first', () => {
        const names = start(() => ({}));
        expect(names.areNamesOwn()).toBe(false);
        names.setNamesOwn(true);
        expect(names.areNamesOwn()).toBe(true);
        names.setNamesOwn(false);
        expect([names.areNamesOwn(), storage.size]).toEqual([false, 0]);
    });
});
