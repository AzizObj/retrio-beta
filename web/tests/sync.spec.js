// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it, beforeAll, jest */

const { webcrypto } = require('crypto');
const { TextDecoder, TextEncoder } = require('util');
const { CompressionStream, DecompressionStream } = require('stream/web');
const { Blob } = require('buffer');
const loadSource = require('./loadSource');

const { cleanPieces, compare, findNews, join, remember, toKey } = loadSource('src/common/Sync/records.ts');

const PLACE = (video) => toKey('guest', 'place', 'show', video);
const THEME = toKey('guest', 'entry', 'custom-themes');
const TITLE = toKey('guest', 'title', 'film');

describe('what another device says', () => {
    it('is only taken in the form that this app writes', () => {
        const good = { [PLACE('1')]: { value: '{}', at: 5 }, [THEME]: { value: null, at: 0 }, [TITLE]: { value: '{}', at: 1e12 } };
        const piece = { value: 'x', at: 5 };
        expect(cleanPieces({
            ...good,
            // A second name for the same thing would go past the time of the first.
            [toKey('device', 'person', 'alice', 'x')]: { value: null, at: 5 },
            [toKey('guest', 'entry', 'custom-themes', 'x')]: piece,
            [toKey('guest', 'place', 'show')]: piece,
            [toKey('guest', 'constructor', 'x')]: piece,
            'no key': piece,
            [toKey('guest', 'entry', 'a')]: { value: 5, at: 5 },
            // Nobody could ever change it again.
            [toKey('guest', 'entry', 'b')]: { value: 'x', at: 1e308 },
            [toKey('guest', 'entry', 'c')]: { value: 'x', at: Number.MAX_SAFE_INTEGER },
            [toKey('guest', 'entry', 'd')]: { value: 'x', at: -1 },
            [toKey('guest', 'entry', 'e')]: null,
        })).toEqual(good);
    });
});

// A device that says what it has, hears the others and takes what they know better.
const createDevice = (local = {}) => {
    let known = {};
    let removed = {};
    const device = {
        local,
        file: {},
        remove: (key, at) => {
            delete device.local[key];
            removed[key] = at;
        },
        // The core had no place for it.
        forget: (key) => {
            delete known[key];
        },
        meet: (others, now) => {
            const all = join([device.file, ...others.map(({ file }) => file)]);
            const own = compare(device.local, known, removed, all, now);
            device.file = join([all, own]);
            Object.entries(findNews(own, device.file)).forEach(([key, { value, at }]) => {
                if (value === null) delete device.local[key];
                else device.local[key] = { value, at: device.local[key]?.at === null || key === THEME ? null : at };
            });
            known = remember(device.file);
            removed = {};
        },
    };
    return device;
};

describe('two devices that were apart', () => {
    it('both keep what the other one changed', () => {
        const [one, two] = [createDevice({ [PLACE('1')]: { value: 'a', at: 10 } }), createDevice({ [PLACE('2')]: { value: 'b', at: 20 } })];
        one.meet([], 100);
        two.meet([one], 101);
        one.meet([two], 102);
        expect(Object.keys(one.local).sort()).toEqual([PLACE('1'), PLACE('2')]);
        expect(two.local).toEqual(one.local);
    });

    it('take the newer one of the same place, and stay with it', () => {
        const [one, two] = [createDevice({ [PLACE('1')]: { value: 'old', at: 10 } }), createDevice({ [PLACE('1')]: { value: 'new', at: 20 } })];
        one.meet([], 100);
        two.meet([one], 101);
        one.meet([two], 102);
        two.meet([one], 103);
        expect([one.local[PLACE('1')].value, two.local[PLACE('1')].value]).toEqual(['new', 'new']);
    });

    it('choose the same one when both have the same time', () => {
        const [one, two] = [createDevice({ [PLACE('1')]: { value: 'x', at: 10 } }), createDevice({ [PLACE('1')]: { value: 'y', at: 10 } })];
        one.meet([], 100);
        two.meet([one], 101);
        one.meet([two], 102);
        expect(one.local).toEqual(two.local);
    });

    it('take away what the other one took away', () => {
        const [one, two] = [createDevice({ [PLACE('1')]: { value: 'a', at: 10 }, [PLACE('2')]: { value: 'b', at: 10 } }), createDevice()];
        one.meet([], 100);
        two.meet([one], 101);
        two.remove(PLACE('1'), 101);
        two.meet([one], 102);
        one.meet([two], 103);
        expect(Object.keys(one.local)).toEqual([PLACE('2')]);
        two.meet([one], 104);
        expect(Object.keys(two.local)).toEqual([PLACE('2')]);
    });

    it('take away the last thing of its kind too', () => {
        const PERSON = toKey('device', 'person', 'x');
        const [one, two] = [createDevice({ [PERSON]: { value: 'Sara', at: null } }), createDevice()];
        one.meet([], 100);
        two.meet([one], 101);
        two.remove(PERSON, 101);
        two.meet([one], 102);
        one.meet([two], 103);
        expect([one.local, two.local]).toEqual([{}, {}]);
    });

    it('hear the last change also when the clock of one is ahead', () => {
        const [one, two] = [createDevice({ [PLACE('1')]: { value: 'a', at: 7200 }, [PLACE('2')]: { value: 'a', at: 7200 } }), createDevice()];
        one.meet([], 7200);
        two.meet([one], 100);
        two.remove(PLACE('1'), 110);
        two.local[PLACE('2')] = { value: 'later', at: 110 };
        two.meet([one], 120);
        one.meet([two], 7300);
        [one, two].forEach(({ local }) => {
            expect(local[PLACE('1')]).toBe(undefined);
            expect(local[PLACE('2')].value).toBe('later');
        });
    });

    it('do not lose the one that made room for others on one of them', () => {
        const [one, two] = [createDevice({ [PLACE('1')]: { value: 'a', at: 10 }, [PLACE('2')]: { value: 'b', at: 20 } }), createDevice()];
        one.meet([], 100);
        two.meet([one], 101);
        delete two.local[PLACE('1')];
        two.meet([one], 102);
        one.meet([two], 103);
        expect(Object.keys(one.local)).toHaveLength(2);
    });

    it('do not lose anything because one of them was cleared', () => {
        const places = () => Object.fromEntries(['1', '2', '3', '4'].map((video) => [PLACE(video), { value: 'a', at: 10 }]));
        const [one, two] = [createDevice({ ...places(), [THEME]: { value: 'red', at: null } }), createDevice()];
        one.meet([], 100);
        two.meet([one], 101);
        ['1', '2', '3', '4'].forEach((video) => delete two.local[PLACE(video)]);
        two.meet([one], 102);
        one.meet([two], 103);
        expect(Object.keys(one.local)).toHaveLength(5);
        expect(Object.keys(two.local)).toHaveLength(5);
    });

    describe('with the watched episodes of a series', () => {
        const SHOW = toKey('guest', 'title', 'tt9');
        const EPISODE = (number) => toKey('guest', 'episode', 'tt9', `tt9:1:${number}`);
        const show = (state, at) => ({ value: JSON.stringify({ state }), at });
        const seen = { value: '1', at: 10 };

        it('do not take one away because the title is from before the app knew them', () => {
            const others = { [SHOW]: { ...show({ watchedVideos: [] }), at: 10 }, [EPISODE(1)]: seen };
            const known = remember(others);
            const now = compare({ [SHOW]: show({ watched: 'old marks' }, 50) }, known, {}, others, 100);
            expect(now[EPISODE(1)]).toBeUndefined();
            const later = compare({ [SHOW]: show({ watchedVideos: [] }, 60) }, known, {}, others, 100);
            expect(later[EPISODE(1)]).toEqual({ value: null, at: 100 });
        });

        it('keep one that a new device saw after another one took it away', () => {
            const others = { [EPISODE(1)]: { value: null, at: 20 }, [EPISODE(2)]: { value: null, at: 80 } };
            const own = compare({ [SHOW]: show({ watchedVideos: [] }, 50), [EPISODE(1)]: { value: '1', at: 50 }, [EPISODE(2)]: { value: '1', at: 50 } }, {}, {}, others, 100);
            const all = join([others, own]);
            expect([all[EPISODE(1)].value, all[EPISODE(2)].value]).toEqual(['1', null]);
        });

        it('do not take what came halfway for a change of their own', () => {
            const before = { [THEME]: { value: 'old', at: 10 }, [EPISODE(1)]: seen, [SHOW]: { ...show({ watchedVideos: [] }), at: 10 } };
            const others = { ...before, [THEME]: { value: 'theirs', at: 30 }, [EPISODE(1)]: { value: null, at: 30 } };
            const local = { [THEME]: { value: 'theirs', at: null }, [SHOW]: show({ watchedVideos: [] }, 10) };
            const halfway = compare(local, remember(before), {}, others, 100, true);
            expect([halfway[THEME].at, halfway[EPISODE(1)].at]).toEqual([30, 30]);
            // And somebody who chose something else in between did choose it.
            expect(compare({ ...local, [THEME]: { value: 'mine', at: null } }, remember(before), {}, others, 100, true)[THEME]).toEqual({ value: 'mine', at: 100 });
        });
    });

    it('never take a title away because it is missing', () => {
        const [one, two] = [createDevice({ [TITLE]: { value: 'film', at: 10 }, [THEME]: { value: 'red', at: null } }), createDevice()];
        one.meet([], 100);
        two.meet([one], 101);
        delete two.local[TITLE];
        two.meet([one], 102);
        one.meet([two], 103);
        expect(one.local[TITLE].value).toBe('film');
        expect(two.local[TITLE].value).toBe('film');
    });
});

describe('a device that comes to the others', () => {
    it('takes their choices over the ones that the app starts with, and changes them later', () => {
        const [one, two] = [createDevice({ [THEME]: { value: 'red', at: null } }), createDevice({ [THEME]: { value: 'default', at: null } })];
        one.meet([], 100);
        two.meet([one], 101);
        expect(two.local[THEME].value).toBe('red');
        two.local[THEME] = { value: 'blue', at: null };
        two.meet([one], 102);
        one.meet([two], 103);
        expect(one.local[THEME].value).toBe('blue');
    });

    it('takes what appears later on a new device for what the app starts with', () => {
        const LANGUAGE = toKey('guest', 'setting', 'interfaceLanguage');
        const [one, two] = [createDevice({ [LANGUAGE]: { value: 'ar', at: null } }), createDevice({ [THEME]: { value: 'red', at: null } })];
        one.meet([], 100);
        two.meet([one], 101);
        delete two.local[LANGUAGE];
        two.forget(LANGUAGE);
        two.local[LANGUAGE] = { value: 'eng', at: null };
        two.meet([one], 102);
        one.meet([two], 103);
        expect([one.local[LANGUAGE].value, two.local[LANGUAGE].value]).toEqual(['ar', 'ar']);
    });

    it('says nothing about people who are not on it', () => {
        const other = toKey('account:x', 'place', 'show', '1');
        const pieces = compare({ [THEME]: { value: 'red', at: null } }, { [other]: ['mark', 5] }, {}, {}, 100);
        expect(Object.keys(pieces)).toEqual([THEME]);
    });

    it('does not win for years with a clock that is wrong', () => {
        expect(compare({ [PLACE('1')]: { value: 'a', at: 9999 } }, {}, {}, {}, 100)[PLACE('1')].at).toBe(100);
    });
});

describe('the code', () => {
    let code;

    beforeAll(() => {
        Object.assign(global, { TextDecoder, TextEncoder, CompressionStream, DecompressionStream, Blob });
        Object.defineProperty(global, 'crypto', { value: webcrypto, configurable: true });
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
        code = loadSource('src/common/Sync/code.ts');
    });

    it('is another one every time, and can be typed the way people type', () => {
        const made = code.createCode();
        expect(made).toHaveLength(25);
        expect(code.createCode()).not.toBe(made);
        expect(code.showCode(made)).toMatch(/^(\w{5}-){4}\w{5}$/);
        expect(code.cleanCode(` ${code.showCode(made).toLowerCase()} `)).toBe(made);
        expect(code.cleanCode('OIL'.padEnd(25, 'A'))).toBe('011'.padEnd(25, 'A'));
        expect(code.cleanCode(made.slice(1))).toBe(null);
        expect(code.cleanCode('U'.repeat(25))).toBe(null);
    });

    it('opens the file of a device, and nothing else does', async () => {
        const made = code.createCode();
        const file = await code.lock(made, 'one', 'فيلم and more');
        expect(file).not.toContain('more');
        expect(await code.unlock(made, 'one', file)).toBe('فيلم and more');
        expect(await code.unlock(code.createCode(), 'one', file)).toBe(null);
        expect(await code.unlock(made, 'two', file)).toBe(null);
        expect(await code.unlock(made, 'one', file.replace('"data":"', '"data":"AAAA'))).toBe(null);
        expect(await code.unlock(made, 'one', 'no file')).toBe(null);
    });
});
