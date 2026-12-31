// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, it, jest */

const loadSource = require('./loadSource');

const BASE = 'http://127.0.0.1:11470';
const FILM = { type: 'movie', imdb: 'tt0068646', name: 'The Godfather', year: 1972 };
const HOUR = 60 * 60 * 1000;

global.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
global.window = { addEventListener: () => undefined };

describe('what Trakt hears of a title', () => {
    const { createReport } = loadSource('src/common/Trakt/report.ts');
    let now = 0;
    let said = [];
    let report = null;
    const play = (from, seconds, isPaused = false) => {
        for (let second = 0; second <= seconds; second++) {
            now += 1000;
            report.tick(from + second * 1000, HOUR, isPaused);
        }
    };
    const actions = () => said.map(({ action }) => action);

    beforeEach(() => {
        now = 0;
        said = [];
        jest.spyOn(Date, 'now').mockImplementation(() => now);
        report = createReport(FILM, (watch) => said.push(watch));
    });
    afterEach(() => jest.restoreAllMocks());

    it('is nothing when somebody only looks at it', () => {
        play(0, 20);
        report.pause();
        report.stop(false);
        expect(said).toEqual([]);
    });

    it('is nothing when somebody jumps to the end and goes away', () => {
        play(0, 5);
        play(0.95 * HOUR, 5);
        report.stop(true);
        expect(said).toEqual([]);
    });

    it('has the beginning, the pause and the end', () => {
        play(0, 40);
        report.pause();
        report.pause();
        play(41000, 3, true);
        play(44000, 10);
        report.stop(false);
        report.stop(false);
        expect(actions()).toEqual(['start', 'pause', 'start', 'stop']);
        expect(said[0]).toMatchObject(FILM);
        expect(said[3].progress).toBeCloseTo(1.5);
    });

    it('comes once a minute while it plays', () => {
        play(0, 30 + 3 * 60);
        expect(actions()).toEqual(['start', 'at', 'at', 'at']);
    });

    it('is the whole title once the credits begin, however long they are', () => {
        play(0.7 * HOUR, 60);
        report.stop(true);
        expect(said.at(-1)).toMatchObject({ action: 'stop', progress: 90 });
    });

    it('waits for a length', () => {
        for (let second = 0; second < 90; second++) report.tick(second * 1000, null, false);
        report.stop(false);
        expect(said).toEqual([]);
    });
});

describe('the title that Trakt knows', () => {
    const { getTitle } = loadSource('src/routes/Player/useTraktReport.ts', { 'stremio/common': {}, 'stremio/common/Trakt': {} });
    const player = (content, id = content.id) => ({ selected: { streamRequest: { path: { id } } }, metaItem: { type: 'Ready', content: { videos: [], ...content } } });

    it('is a film with its year', () => {
        expect(getTitle(player({ id: 'tt0068646', type: 'movie', name: 'The Godfather', releaseInfo: '1972' }))).toEqual(FILM);
        expect(getTitle(player({ id: 'tt0068646', type: 'movie', name: 'The Godfather', releaseInfo: null }))).toEqual({ type: 'movie', imdb: 'tt0068646', name: 'The Godfather' });
    });

    it('is an episode with the numbers on the screen, also when a source is asked with others', () => {
        const series = { id: 'tt0944947', type: 'series', name: 'Game of Thrones', releaseInfo: '2011–2019', videos: [{ id: 'tt0944947:2:1', season: 1, episode: 11 }, { id: 'tt0944947:0:1', season: 0, episode: 1 }] };
        expect(getTitle(player(series, 'tt0944947:2:1'))).toMatchObject({ type: 'series', imdb: 'tt0944947', year: 2011, season: 1, number: 11 });
        expect(getTitle(player(series, 'tt0944947:0:1'))).toMatchObject({ season: 0, number: 1 });
        expect(getTitle(player(series, 'tt0944947:9:9'))).toBeNull();
    });

    it('is none for a channel, a video of an add-on, or a link', () => {
        expect(getTitle(player({ id: 'tt1', type: 'tv', name: 'News' }))).toBeNull();
        expect(getTitle(player({ id: 'yt_id:abc', type: 'movie', name: 'Clip' }))).toBeNull();
        expect(getTitle({ selected: null, metaItem: null })).toBeNull();
        expect(getTitle({ selected: { streamRequest: null }, metaItem: { type: 'Loading' } })).toBeNull();
    });
});

describe('the way to the engine', () => {
    const answer = (body, ok = true) => ({ ok, json: async () => body });
    const start = async (films = { ready: true, refused: false }) => {
        jest.resetModules();
        const load = require('./loadSource');
        global.fetch = jest.fn(async () => answer(films));
        const { askEngine } = load('src/common/Films/engine.ts');
        const trakt = load('src/common/Trakt/engine.ts');
        await askEngine(BASE);
        global.fetch.mockClear();
        return trakt;
    };

    it('is not asked without an engine', async () => {
        const { askTrakt, tellTrakt } = await start({});
        expect(await askTrakt('main')).toBeNull();
        tellTrakt('main', { ...FILM, action: 'start', progress: 1 });
        await Promise.resolve();
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('asks for the person who sits here', async () => {
        const { askTrakt } = await start();
        global.fetch.mockResolvedValue(answer({ state: 'off', waiting: 0 }));
        expect(await askTrakt('main')).toEqual({ state: 'off', waiting: 0 });
        await askTrakt('main', '/connect');
        await askTrakt('0f8fad5b-d9cb-469f-a165-70867728950e', '/leave');
        expect(global.fetch.mock.calls.map(([url, { method }]) => `${method} ${url}`)).toEqual([
            `GET ${BASE}/trakt/main`,
            `POST ${BASE}/trakt/main/connect`,
            `POST ${BASE}/trakt/0f8fad5b-d9cb-469f-a165-70867728950e/leave`,
        ]);
    });

    it('is quiet when nobody answers', async () => {
        const { askTrakt } = await start();
        global.fetch.mockResolvedValueOnce(answer(null, false));
        expect(await askTrakt('main', '/connect')).toBeNull();
        global.fetch.mockRejectedValueOnce(new Error('offline'));
        expect(await askTrakt('main')).toBeNull();
    });

    it('tells one thing after the other, also after one was lost', async () => {
        const { tellTrakt } = await start();
        const order = [];
        global.fetch.mockImplementation(async (_url, { body }) => {
            const { action } = JSON.parse(body);
            if (action === 'start') await new Promise((resolve) => setTimeout(resolve, 20));
            order.push(action);
            if (action === 'pause') throw new Error('lost');
            return answer(null);
        });
        ['start', 'pause', 'stop'].forEach((action) => tellTrakt('main', { ...FILM, action, progress: 1 }));
        await new Promise((resolve) => setTimeout(resolve, 60));
        expect(order).toEqual(['start', 'pause', 'stop']);
    });

    it('waits for nothing when the page goes away', async () => {
        const { tellTrakt } = await start();
        const sent = [];
        global.fetch.mockImplementation((_url, { body }) => {
            sent.push(JSON.parse(body).action);
            return new Promise(() => undefined);
        });
        tellTrakt('main', { ...FILM, action: 'at', progress: 81 });
        await new Promise((resolve) => setTimeout(resolve, 5));
        tellTrakt('main', { ...FILM, action: 'stop', progress: 82 }, true);
        expect(sent).toEqual(['at', 'stop']);
    });
});
