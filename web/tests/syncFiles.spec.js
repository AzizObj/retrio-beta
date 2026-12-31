// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it, beforeAll, beforeEach, afterEach, jest */

const { webcrypto } = require('crypto');
const { TextDecoder, TextEncoder } = require('util');
const { CompressionStream, DecompressionStream } = require('stream/web');
const { Blob } = require('buffer');
const loadSource = require('./loadSource');

const DAY = 24 * 60 * 60 * 1000;
const PLACE = { time: 5, duration: 100, credits: null, updated: 50, link: null, size: null, label: null, watched: false, reached: 0 };
const KEY = 'watch-progress:guest:tt1';

const createStorage = () => Object.create({
    getItem(key) { return Object.prototype.hasOwnProperty.call(this, key) ? this[key] : null; },
    setItem(key, value) { this[key] = String(value); },
    removeItem(key) { delete this[key]; },
});

const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));

// The folder in the cloud, and the shell of every device around it.
const createCloud = () => {
    const folders = {};
    const cloud = {
        folders,
        refuses: false,
        createDevice: () => {
            const storage = createStorage();
            const secrets = {};
            let folder = 'one';
            const listeners = new Set();
            const answer = (event, body) => setTimeout(() => listeners.forEach((listener) => listener({ data: JSON.stringify({ args: [event, body] }) })), 0);
            const readFolder = () => ({ folder, files: Object.entries(folders[folder] ?? {}).map(([device, text]) => ({ device, text })), error: null });
            const webview = {
                addEventListener: (_name, listener) => listeners.add(listener),
                removeEventListener: (_name, listener) => listeners.delete(listener),
                postMessage: (message) => {
                    const [method, params] = JSON.parse(message).args;
                    if (method === 'sync-read') answer('sync-files', readFolder());
                    if (method === 'read-secret') answer('secret', { name: params, value: secrets[params] ?? null });
                    if (method === 'save-secret') {
                        secrets[params.name] = params.value;
                        answer('secret', params);
                    }
                    if (method === 'sync-save') {
                        if (!cloud.refuses) folders[folder] = { ...folders[folder], [params.device]: params.text };
                        answer('sync-saved', { error: cloud.refuses ? 'full' : null });
                    }
                },
            };
            const device = {
                storage,
                reloads: 0,
                choose: (name) => {
                    folder = name;
                    return readFolder();
                },
                // A new page of the app.
                open: () => {
                    global.localStorage = storage;
                    global.sessionStorage = createStorage();
                    global.chrome = { webview };
                    global.requestIdleCallback = (callback) => setTimeout(callback, 0);
                    global.document = { hidden: false, addEventListener: () => undefined };
                    global.window = { addEventListener: () => undefined, setInterval: () => 1, clearInterval: () => undefined, location: { reload: () => device.reloads++ } };
                    return { sync: loadSource('src/common/Sync/sync.ts', {}), places: loadSource('src/common/WatchProgress/places.ts', {}) };
                },
            };
            return device;
        },
    };
    return cloud;
};

const place = (device) => JSON.parse(device.storage.getItem(KEY) ?? 'null');
const meet = async (...devices) => {
    for (const device of devices) {
        await device.open().sync.prepareSync();
        await wait(80);
    }
};

const noteRemoved = (device, ...key) => device.storage.setItem('sync-removed', JSON.stringify({ [JSON.stringify(key)]: Date.now() }));

describe('the files of the devices', () => {
    let cloud, one, two, now;

    beforeAll(() => {
        Object.assign(global, { TextDecoder, TextEncoder, CompressionStream, DecompressionStream, Blob });
        Object.defineProperty(global, 'crypto', { value: webcrypto, configurable: true });
    });

    beforeEach(async () => {
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        now = 1000 * DAY;
        jest.spyOn(Date, 'now').mockImplementation(() => now);
        cloud = createCloud();
        [one, two] = [cloud.createDevice(), cloud.createDevice()];
        one.storage.setItem(KEY, JSON.stringify({ tt1: PLACE }));
        const code = await one.open().sync.startSync('one');
        await wait(80);
        await two.open().sync.joinSync(two.choose('one'), code, async () => undefined);
        await wait(80);
        await two.open().sync.prepareSync();
        await wait(80);
    });

    // A page still has something to say when its test is over.
    afterEach(async () => {
        await wait(80);
        jest.restoreAllMocks();
    });

    it('bring a place to the other device', () => {
        expect(place(two).tt1.time).toBe(5);
        expect(Object.keys(cloud.folders.one)).toHaveLength(2);
    });

    it('take a place away also on a device that was off for a year', async () => {
        one.storage.removeItem(KEY);
        noteRemoved(one, 'guest', 'place', 'tt1', 'tt1');
        await one.open().sync.prepareSync();
        await wait(80);
        now += 365 * DAY;
        await one.open().sync.prepareSync();
        await wait(80);
        expect(place(one)).toBe(null);
        await two.open().sync.prepareSync();
        await wait(80);
        expect(place(two)).toBe(null);
        await one.open().sync.prepareSync();
        expect(place(one)).toBe(null);
    });

    it('are read also when one of them says nothing', async () => {
        const { lock } = loadSource('src/common/Sync/code.ts', {});
        const { sync } = one.open();
        await sync.prepareSync();
        for (const [index, text] of ['no json', '[]', '{"version":1,"pieces":null}', '{"version":1,"pieces":{"x":1}}'].entries()) {
            cloud.folders.one[`broken-${index}`] = await lock(sync.getCode(), `broken-${index}`, text);
        }
        one.storage.setItem(KEY, JSON.stringify({ tt1: { ...PLACE, time: 70, updated: now } }));
        await meet(one, two);
        expect(place(two).tt1.time).toBe(70);
    });

    it('never take more memory than a library needs', async () => {
        const { readAll } = loadSource('src/common/Sync/code.ts', {});
        const stream = () => new Blob(['x'.repeat(100000)]).stream();
        expect((await readAll(stream(), 100000)).length).toBe(100000);
        await expect(readAll(stream(), 99999)).rejects.toThrow();
    });

    it('go whole and alone to another folder', async () => {
        const { sync } = one.open();
        await sync.prepareSync();
        await wait(80);
        await sync.stopSync();
        one.choose('other');
        await sync.startSync('other');
        expect(Object.keys(cloud.folders.other)).toHaveLength(1);
        expect(Object.keys(cloud.folders.one)).toHaveLength(2);
    });

    it('are not there when the folder takes nothing, and the person hears of it', async () => {
        const three = cloud.createDevice();
        cloud.refuses = true;
        const { sync } = three.open();
        await expect(sync.startSync('one')).rejects.toThrow();
        expect(sync.getState()).toBe(null);
    });

    it('never open the app of a person who was taken away', async () => {
        const people = { selected: 'x', people: [{ id: 'x', name: 'Sara' }] };
        one.storage.setItem('people', JSON.stringify({ ...people, selected: null }));
        await one.open().sync.prepareSync();
        await wait(80);
        await two.open().sync.prepareSync();
        await wait(80);
        two.storage.setItem('people', JSON.stringify({ ...JSON.parse(two.storage.getItem('people')), selected: 'x' }));

        one.storage.setItem('people', JSON.stringify({ selected: null, people: [] }));
        noteRemoved(one, 'device', 'person', 'x');
        await one.open().sync.prepareSync();
        await wait(80);
        const before = two.reloads;
        const opened = jest.fn();
        two.open().sync.prepareSync().then(opened);
        await wait(50);
        expect(two.reloads).toBe(before + 1);
        expect(opened).not.toHaveBeenCalled();
        expect(JSON.parse(two.storage.getItem('people')).people).toEqual([]);
    });

    it('lose a whole title that somebody took away, also an episode that had no room there', async () => {
        const { places } = one.open();
        places.setPlaces('show', { a: PLACE, b: PLACE });
        await meet(one, two);
        // Two has no room for one of them, and takes the title away.
        const page = two.open();
        await page.sync.prepareSync();
        two.storage.setItem('watch-progress:guest:show', JSON.stringify({ a: PLACE }));
        page.places.forgetTitle('show');
        await wait(80);
        await meet(two, one, two);
        expect([one, two].map(({ storage }) => storage.getItem('watch-progress:guest:show'))).toEqual([null, null]);
        expect(place(one).tt1.time).toBe(5);
    });

    it('take nothing away in the folder of somebody else', async () => {
        const three = cloud.createDevice();
        three.storage.setItem(KEY, JSON.stringify({ tt1: PLACE }));
        three.choose('theirs');
        const code = await three.open().sync.startSync('theirs');
        await wait(80);
        two.open().places.forgetTitle('tt1');
        two.choose('theirs');
        await two.open().sync.joinSync(two.choose('theirs'), code, async () => undefined);
        await wait(80);
        await meet(two, three, two);
        expect([place(two).tt1.time, place(three).tt1.time]).toEqual([5, 5]);
    });

    it('hear of the last removal when somebody turns it off', async () => {
        const { sync, places } = two.open();
        await sync.prepareSync();
        places.forgetTitle('tt1');
        await sync.stopSync();
        await wait(80);
        await meet(one);
        expect(place(one)).toBe(null);
    });

    it('take a place of a guest away also when somebody was signed in then', async () => {
        const profile = (user) => JSON.stringify({ auth: user && { user: { _id: user } }, settings: { subtitlesSize: 100 } });
        two.storage.setItem('profile', profile('me'));
        await meet(two);
        const page = one.open();
        await page.sync.prepareSync();
        page.places.forgetTitle('tt1');
        await meet(one, two);
        two.storage.setItem('profile', profile(null));
        await meet(two, one);
        expect([place(one), place(two)]).toEqual([null, null]);
    });

    it('never make an old value new because the storage was full', async () => {
        const choose = (device, selected) => device.storage.setItem('custom-themes', JSON.stringify({ selected }));
        const chosen = ({ storage }) => JSON.parse(storage.getItem('custom-themes')).selected;
        choose(one, 'blue');
        await meet(one);
        const setItem = Object.getPrototypeOf(two.storage).setItem;
        two.storage.setItem = function(key, value) {
            if (key === 'sync-known') throw new Error('full');
            setItem.call(this, key, value);
        };
        await meet(two);
        expect(chosen(two)).toBe('blue');
        delete two.storage.setItem;
        now += DAY;
        await meet(one);
        choose(one, 'green');
        await meet(one, two, one);
        expect([chosen(one), chosen(two)]).toEqual(['green', 'green']);
    });
});
