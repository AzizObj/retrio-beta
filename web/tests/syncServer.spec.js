// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeAll, beforeEach, describe, expect, it, jest */

const { webcrypto } = require('crypto');
const loadSource = require('./loadSource');

// With REAL_SYNC_SERVER=http://127.0.0.1:8787 the devices talk to the real server, and not to the small one below.
const REAL = process.env.REAL_SYNC_SERVER;
const SERVER = REAL ?? 'http://server.test';
const realFetch = global.fetch;

const PLACE = { time: 5, duration: 100, credits: null, updated: 50, link: null, size: null, label: null, watched: false, reached: 0 };
const KEY = 'watch-progress:guest:tt1';
const SHOW = { _id: 'tt9', _mtime: '2026-12-26T10:00:00Z', name: 'Show', type: 'series', removed: false, temp: false, state: { watched: null, watchedVideos: [] } };

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const createStorage = () => Object.create({
    getItem(key) { return Object.prototype.hasOwnProperty.call(this, key) ? this[key] : null; },
    setItem(key, value) { this[key] = String(value); },
    removeItem(key) { delete this[key]; },
});

const createServer = () => {
    const rooms = createServer.rooms = new Map();
    let clock = 0;
    const say = (status, body) => ({ status, ok: status === 200, body: new Blob([JSON.stringify(body)]).stream(), json: async () => body });
    return async (address, { method = 'GET', headers, body }) => {
        const { pathname, searchParams } = new URL(address);
        const [, , , name, device] = pathname.split('/');
        const key = headers.Authorization;
        if (method === 'PUT' && !rooms.has(name)) rooms.set(name, { key, boxes: new Map() });
        const room = rooms.get(name);
        if (room === undefined || room.key !== key) return say(404, {});
        if (room.isGone) return say(410, {});
        if (method === 'PUT') {
            room.boxes.set(device, { version: ++clock, text: body });
            return say(200, { version: clock });
        }
        const all = Array.from(room.boxes);
        return say(200, {
            version: Math.max(0, ...all.map(([, { version }]) => version)),
            devices: all.map(([device, { version }]) => ({ device, version })),
            boxes: all.filter(([device, { version }]) => (version > Number(searchParams.get('after')) || Number(searchParams.get('after')) > Math.max(...all.map(([, box]) => box.version))) && device !== searchParams.get('except')).map(([device, { version, text }]) => ({ device, version, text })),
        });
    };
};

const createDevice = (net) => {
    const secrets = {};
    const listeners = new Set();
    const answer = (event, body) => setTimeout(() => listeners.forEach((listener) => listener({ data: JSON.stringify({ args: [event, body] }) })), 0);
    const webview = {
        addEventListener: (_name, listener) => listeners.add(listener),
        removeEventListener: (_name, listener) => listeners.delete(listener),
        postMessage: (message) => {
            const [method, params] = JSON.parse(message).args;
            if (method === 'read-secret') answer('secret', { name: params, value: secrets[params] ?? null });
            if (method === 'save-secret') {
                secrets[params.name] = params.value;
                answer('secret', params);
            }
        },
    };
    const device = {
        storage: createStorage(),
        online: true,
        reloads: 0,
        // A minute goes by.
        tick: async () => undefined,
        open: () => {
            global.localStorage = device.storage;
            global.sessionStorage = createStorage();
            global.chrome = { webview };
            global.requestIdleCallback = (callback) => callback();
            global.document = { hidden: false, addEventListener: () => undefined };
            global.fetch = async (address, options) => {
                net.push({ address, ...options });
                if (!device.online) throw new TypeError('Failed to fetch');
                return net.answer(address, options);
            };
            global.window = {
                addEventListener: () => undefined,
                setInterval: (callback) => {
                    device.tick = async () => {
                        global.localStorage = device.storage;
                        global.fetch = page.fetch;
                        callback();
                        await wait(60);
                    };
                    return 1;
                },
                clearInterval: () => undefined,
                location: { reload: () => device.reloads++ },
            };
            const page = { fetch: global.fetch, sync: loadSource('src/common/Sync/sync.ts', {}) };
            return page.sync;
        },
    };
    return device;
};

const start = async (device) => {
    const sync = device.open();
    await sync.prepareSync();
    await wait(60);
    return sync;
};

const place = ({ storage }) => JSON.parse(storage.getItem(KEY) ?? 'null');
const readShow = ({ storage }) => JSON.parse(storage.getItem('library') ?? '{"items":{}}').items.tt9;
const watched = (device) => readShow(device)?.state.watchedVideos;
// As the core saves it: the newer half of the library is a part of its own.
const watch = ({ storage }, watchedVideos, minute) => {
    const text = JSON.stringify({ uid: null, items: { tt9: { ...SHOW, _mtime: `2026-12-27T10:${minute}:00Z`, state: { ...SHOW.state, watchedVideos } } } });
    storage.setItem('library', text);
    storage.setItem('library_recent', text);
};

describe(`the devices of a person ${REAL ? 'on the real server' : 'on our server'}`, () => {
    let net, one, two, code;

    beforeAll(() => {
        Object.assign(global, { TextDecoder, TextEncoder, CompressionStream, DecompressionStream, Blob });
        Object.defineProperty(global, 'crypto', { value: webcrypto, configurable: true });
        process.env.SYNC_SERVER = SERVER;
    });

    beforeEach(async () => {
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        net = Object.assign([], { answer: REAL ? realFetch : createServer() });
        [one, two] = [createDevice(net), createDevice(net)];
        one.storage.setItem(KEY, JSON.stringify({ tt1: PLACE }));
        code = await one.open().startSync(null);
        expect(await two.open().joinServer(code, async () => undefined)).toBe(true);
        await start(two);
    });

    afterEach(async () => {
        await wait(60);
        jest.restoreAllMocks();
    });

    it('find each other with the code alone', async () => {
        expect(place(two).tt1.time).toBe(5);
        await start(one);
        const state = (await start(two)).getState();
        expect([state.devices, state.folder, state.problem]).toEqual([2, null, null]);
    });

    it('tell the server neither the code nor what is in a box', () => {
        const said = JSON.stringify(net.map(({ address, headers, body }) => [address, headers, body]));
        expect(said.toUpperCase()).not.toContain(code);
        expect(said).not.toMatch(/tt1|watch-progress|guest/);
        expect(net.every(({ credentials, cache, referrerPolicy }) => credentials === 'omit' && cache === 'no-store' && referrerPolicy === 'no-referrer')).toBe(true);
    });

    it('keep the episodes of both when each watched another one', async () => {
        watch(one, [['tt9:1:', 1, 3]], '10');
        await start(one);
        await start(two);
        expect(watched(two)).toEqual([['tt9:1:', 1, 3]]);
        // Both are away from each other, and the later one does not know the episode of the earlier one.
        watch(one, [['tt9:1:', 1, 4]], '20');
        watch(two, [['tt9:1:', 1, 3], ['tt9:2:', 1, 1]], '30');
        await start(one);
        await start(two);
        await start(one);
        const both = [['tt9:1:', 1, 4], ['tt9:2:', 1, 1]];
        expect([watched(one), watched(two)]).toEqual([both, both]);
        expect(readShow(one)._mtime).toBe('2026-12-27T10:30:00Z');
        // The part that the core reads first has them too.
        expect(JSON.parse(one.storage.getItem('library_recent')).items.tt9.state.watchedVideos).toEqual(both);
    });

    it('hear of an episode that is not watched any more', async () => {
        watch(one, [['tt9:1:', 1, 3]], '10');
        await start(one);
        await start(two);
        watch(two, [['tt9:1:', 1, 1], ['tt9:1:', 3, 3]], '20');
        await start(two);
        await start(one);
        await start(two);
        const left = [['tt9:1:', 1, 1], ['tt9:1:', 3, 3]];
        expect([watched(one), watched(two)]).toEqual([left, left]);
    });

    it('lose nothing when both save at the same moment', async () => {
        const [first, second] = [await start(one), await start(two)];
        expect([first.getState().problem, second.getState().problem]).toEqual([null, null]);
        one.storage.setItem('custom-themes', JSON.stringify({ selected: 'noir-sea' }));
        two.storage.setItem('watch-progress:guest:tt2', JSON.stringify({ tt2: PLACE }));
        await Promise.all([one.tick(), two.tick()]);
        await start(one);
        await start(two);
        await start(one);
        expect([one, two].map(({ storage }) => [JSON.parse(storage.getItem('custom-themes')).selected, JSON.parse(storage.getItem('watch-progress:guest:tt2')).tt2.time])).toEqual([['noir-sea', 5], ['noir-sea', 5]]);
    });

    it('open without the internet, and catch up by themselves when it is back', async () => {
        one.online = false;
        const sync = await start(one);
        expect(sync.getState().problem).toBe('server');
        one.storage.setItem(KEY, JSON.stringify({ tt1: { ...PLACE, time: 70, updated: Date.now() } }));
        await one.tick();
        one.online = true;
        await one.tick();
        expect(sync.getState().problem).toBe(null);
        await start(two);
        expect(place(two).tt1.time).toBe(70);
    });

    it('write only when something changed, and never get their own box again', async () => {
        await start(one);
        const before = net.filter(({ method }) => method === 'PUT').length;
        for (let minute = 0; minute < 5; minute++) await one.tick();
        expect(net.filter(({ method }) => method === 'PUT').length).toBe(before);
        const { address } = net[net.length - 1];
        expect(address).toMatch(/after=[1-9]\d*&/);
        expect(address).toMatch(/except=[0-9a-f-]{36}$/);
    });

    it('go on when the storage has no room to say when it was', async () => {
        const { setItem } = Object.getPrototypeOf(one.storage);
        one.storage.setItem = function(key, value) {
            if (key === 'sync') throw new Error('QuotaExceededError');
            setItem.call(this, key, value);
        };
        const sync = await start(one);
        delete one.storage.setItem;
        expect(sync.getState().problem).toBe(null);
        one.storage.setItem(KEY, JSON.stringify({ tt1: { ...PLACE, time: 70, updated: Date.now() } }));
        await one.tick();
        await start(two);
        expect(place(two).tt1.time).toBe(70);
    });

    it('stay apart with another code, and nobody makes a room by guessing', async () => {
        const three = createDevice(net);
        const wrong = (code[0] === '2' ? '3' : '2') + code.slice(1);
        expect(await three.open().joinServer(wrong, async () => undefined)).toBe(false);
        expect(await three.open().joinServer('no code', async () => undefined)).toBe(false);
        expect(await three.open().joinServer(wrong, async () => undefined)).toBe(false);
        expect(three.storage.getItem('sync')).toBe(null);
        three.online = false;
        await expect(three.open().joinServer(code, async () => undefined)).rejects.toThrow();
        await expect(three.open().startSync(null)).rejects.toThrow();
        expect(three.storage.getItem('sync')).toBe(null);
    });

    // The real server has tests of its own for these.
    const itOnOurs = REAL ? it.skip : it;

    itOnOurs('bring everything back when the server lost it, or has an older copy', async () => {
        const [, second] = [await start(one), await start(two)];
        const [room] = Array.from(createServer.rooms.values());
        const copy = Array.from(room.boxes);
        two.storage.setItem('watch-progress:guest:tt2', JSON.stringify({ tt2: PLACE }));
        await two.tick();
        // The copy is from before, and the other device said something since then. So the number alone tells nothing.
        room.boxes = new Map(copy);
        one.storage.setItem('watch-progress:guest:tt3', JSON.stringify({ tt3: PLACE }));
        await start(one);
        await two.tick();
        await start(one);
        expect(JSON.parse(one.storage.getItem('watch-progress:guest:tt2')).tt2.time).toBe(5);
        // Now there is nothing at all.
        createServer.rooms.clear();
        await two.tick();
        expect(second.getState().problem).toBe(null);
        expect((await start(one)).getState().problem).toBe(null);
        expect(Array.from(createServer.rooms.values())[0].boxes.size).toBe(2);
    });

    itOnOurs('bring nothing back that the person took away', async () => {
        Array.from(createServer.rooms.values()).forEach((room) => Object.assign(room, { isGone: true, boxes: new Map() }));
        const sync = await start(one);
        await one.tick();
        expect(sync.getState().problem).toBe('gone');
        expect(place(one).tt1.time).toBe(5);
        expect(Array.from(createServer.rooms.values())[0].boxes.size).toBe(0);
    });

    itOnOurs('do not write over boxes that they cannot read', async () => {
        const sync = await start(one);
        const [room] = Array.from(createServer.rooms.values());
        const count = () => net.filter(({ method }) => method === 'PUT').length;
        one.online = false;
        const again = await start(one);
        one.online = true;
        const real = Array.from(room.boxes);
        room.boxes = new Map(real.map(([device, box]) => [device, { ...box, text: 'something else' }]));
        const before = count();
        await one.tick();
        await one.tick();
        expect([again.getState().problem, count()]).toEqual(['code', before]);
        room.boxes = new Map(real);
        await one.tick();
        expect(again.getState().problem).toBe(null);
        expect(sync).not.toBe(again);
    });

    it('keep an episode that is not watched any more when the app stops in the middle', async () => {
        watch(one, [['tt9:1:', 1, 3]], '10');
        await start(one);
        await start(two);
        one.storage.setItem('watch-progress:guest:tt4', JSON.stringify({ tt4: PLACE }));
        await start(one);
        watch(two, [['tt9:1:', 1, 2]], '20');
        // The storage is full just when the news come in.
        const { setItem } = Object.getPrototypeOf(two.storage);
        two.storage.setItem = function(key, value) {
            if (key.startsWith('watch-progress')) throw new Error('full');
            setItem.call(this, key, value);
        };
        const sync = two.open();
        await sync.prepareSync();
        delete two.storage.setItem;
        await wait(60);
        await start(two);
        await start(one);
        expect([watched(one), watched(two)]).toEqual([[['tt9:1:', 1, 2]], [['tt9:1:', 1, 2]]]);
        expect(JSON.parse(two.storage.getItem('watch-progress:guest:tt4')).tt4.time).toBe(5);
        expect(two.storage.getItem('sync-halfway')).toBe(null);
    });

    it('hear the last of a device that turns it off', async () => {
        const sync = await start(two);
        two.storage.setItem('watch-progress:guest:tt3', JSON.stringify({ tt3: PLACE }));
        await sync.stopSync();
        expect([sync.getState(), sync.getCode()]).toEqual([null, null]);
        await start(one);
        expect(JSON.parse(one.storage.getItem('watch-progress:guest:tt3')).tt3.time).toBe(5);
    });
});
