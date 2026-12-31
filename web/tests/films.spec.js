// Copyright (C) 2026 The Noir Authors

/* global beforeEach, describe, expect, it, jest */

const KEY = '0123456789abcdef0123456789abcdef';
const HERE = 'http://127.0.0.1:11470/';

const storage = new Map();
global.localStorage = {
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => { storage.set(key, value); },
    removeItem: (key) => { storage.delete(key); },
};

const say = (status, body) => ({ ok: status < 300, status, json: async () => body });

const start = (answer) => {
    jest.resetModules();
    storage.clear();
    global.fetch = jest.fn(async (address, options) => answer(address, options));
    return require('./loadSource')('src/common/Films/engine.ts', {});
};

describe('films from the engine', () => {
    beforeEach(() => storage.clear());

    it('has the address of the engine with and without a key, because it still has what it kept', async () => {
        const engine = start((_, { method }) => method ? say(204) : say(200, { ready: false, refused: false }));
        await engine.askEngine(HERE);
        const both = [`${HERE}films/ar/manifest.json`, `${HERE}films/en/manifest.json`];
        const getBoth = () => [engine.getAddress('ar-AR'), engine.getAddress('en-US')];
        expect(getBoth()).toEqual(both);
        for (const key of [KEY, '']) {
            expect(await engine.giveKey(key)).toBeNull();
            expect([getBoth(), engine.getEngine().ready]).toEqual([both, key !== '']);
        }
        await engine.askEngine(null);
        expect(getBoth()).toEqual([null, null]);
    });

    it('needs no key when our server answers, and says whose key is there', async () => {
        let own = false;
        const engine = start((_, { method, body }) => {
            if (method) own = JSON.parse(body).key !== '';
            return method ? say(204) : say(200, { ready: true, own, refused: false });
        });
        const getState = () => [engine.getEngine().ready, engine.getEngine().own];
        await engine.askEngine(HERE);
        expect(getState()).toEqual([true, false]);
        await engine.giveKey(KEY);
        expect(getState()).toEqual([true, true]);
        await engine.giveKey('');
        expect(getState()).toEqual([true, false]);
    });

    it('never keeps the key in the page', async () => {
        const engine = start((_, { method }) => method ? say(204) : say(200, { ready: false, refused: false }));
        await engine.askEngine(HERE);
        await engine.giveKey(KEY);
        engine.saveAddress(engine.getAddress('ar-AR'));
        expect(JSON.stringify([engine.getEngine(), ...storage.values()])).not.toContain(KEY);
        expect(engine.getLastAddress()).toBe(`${HERE}films/ar/manifest.json`);
    });

    it('lets no other address have the key', async () => {
        const engine = start((_, { method }) => method ? say(204) : say(200, { ready: false, refused: false }));
        await engine.askEngine(HERE);
        await engine.giveKey(KEY);
        expect(global.fetch.mock.calls.map(([address, { redirect }]) => [address, redirect])).toEqual([[`${HERE}films`, 'error'], [`${HERE}films/key`, 'error']]);
    });

    it('forgets the engine that went away, also while it takes a key', async () => {
        let take;
        const engine = start((_, { method }) => method ? new Promise((resolve) => { take = resolve; }) : say(200, { ready: false, refused: false }));
        await engine.askEngine(HERE);
        const giving = engine.giveKey(KEY);
        await engine.askEngine(null);
        take(say(204));
        await giving;
        expect(engine.getEngine()).toBeNull();
    });

    it('tells a wrong key from an engine that does not answer', async () => {
        const statuses = [422, 502];
        const engine = start((_, { method }) => method ? say(statuses.shift()) : say(200, { ready: false, refused: false }));
        await engine.askEngine(HERE);
        expect([await engine.giveKey('wrong'), await engine.giveKey(KEY)]).toEqual(['key', 'offline']);
        global.fetch = jest.fn(async () => { throw new TypeError('Failed to fetch'); });
        expect(await engine.giveKey(KEY)).toBe('offline');
        expect(engine.getEngine().ready).toBe(false);
    });

    it('sends nothing to a server on another computer', async () => {
        const engine = start(() => say(200, { ready: true, refused: false }));
        for (const base of ['http://192.168.1.5:11470/', 'https://server.example/', 'http://127.0.0.1.example/', 'http://localhost:11470/', 'nothing', null]) {
            await engine.askEngine(base);
            expect(engine.getEngine()).toBeNull();
        }
        expect(await engine.giveKey(KEY)).toBe('offline');
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('hears the last question only, and tells whether somebody answered', async () => {
        const waiting = [];
        const engine = start((_, { method }) => method ? say(204) : new Promise((resolve, reject) => waiting.push({ resolve, reject })));
        const first = engine.askEngine(HERE);
        const second = engine.askEngine(HERE);
        waiting[1].resolve(say(200, { ready: false, refused: false }));
        expect(await second).toBe(true);
        const third = engine.askEngine(HERE);
        expect(await engine.giveKey(KEY)).toBeNull();
        waiting[0].resolve(say(404));
        waiting[2].resolve(say(200, { ready: false, refused: false }));
        await Promise.all([first, third]);
        expect(engine.getEngine().ready).toBe(true);
        const fourth = engine.askEngine(HERE);
        waiting[3].reject(new TypeError('Failed to fetch'));
        expect(await fourth).toBe(false);
        expect(engine.getEngine()).toBeNull();
    });

    it('knows a server that has no films', async () => {
        const answers = [say(404), say(200, { something: 'else' }), say(200, { ready: true, refused: true })];
        const engine = start(() => answers.shift());
        await engine.askEngine(HERE);
        expect(engine.getEngine()).toBeNull();
        await engine.askEngine(HERE);
        expect(engine.getEngine()).toBeNull();
        await engine.askEngine(HERE);
        expect([engine.getEngine().refused, engine.getAddress('en-US')]).toEqual([true, `${HERE}films/en/manifest.json`]);
    });

    it('asks for the pages again only when they would be others', () => {
        const { isAskedAnew } = start(() => say(404));
        const good = { language: 'ar', ready: true, refused: false };
        const refused = { ...good, refused: true };
        const none = { ...good, ready: false };
        expect([[null, good], [good, good], [good, refused], [none, none]].map(([before, now]) => isAskedAnew(before, now))).toEqual([false, false, false, false]);
        expect([[good, { ...good, language: 'en' }], [none, good], [good, none], [refused, good]].map(([before, now]) => isAskedAnew(before, now))).toEqual([true, true, true, true]);
    });
});
