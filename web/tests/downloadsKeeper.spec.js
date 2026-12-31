// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, it, jest */

const loadSource = require('./loadSource');

const film = (state, id = 'a') => ({ id, state, about: { film: { id: 'tt1', name: 'The Film' } } });

describe('the news of a download', () => {
    let films;
    let added;
    let shown;
    let renewed;
    let render;
    let comeOnline;
    let leave;

    beforeEach(() => {
        added = new Set();
        shown = [];
        renewed = [];
        const slots = [];
        let next = 0;
        let looks = 0;
        Object.defineProperty(global, 'navigator', { value: { onLine: true }, configurable: true, writable: true });
        global.window = { addEventListener: (_name, listener) => { comeOnline = listener; }, removeEventListener: jest.fn() };
        const react = {
            useRef: (current) => (slots[next++] ??= { current }),
            useReducer: () => [looks, () => { looks++; }],
            useEffect: (effect, deps) => {
                const slot = slots[next++] ??= { deps: null };
                if (slot.deps?.every((dep, index) => dep === deps[index])) return;
                slot.cleanup?.();
                slot.deps = deps;
                slot.cleanup = effect();
            },
        };
        const t = (key) => key;
        const toast = { show: ({ title }) => shown.push(title) };
        const { default: DownloadsKeeper } = loadSource('src/common/Downloads/DownloadsKeeper.tsx', {
            react,
            'react-i18next': { useTranslation: () => ({ t }) },
            'stremio/common/Films': { getOwnName: () => null, useOwnNames: () => false, wantWords: jest.fn() },
            'stremio/common/useModelState': { __esModule: true, default: () => ({ baseUrl: null }) },
            'stremio/common/Toast/useToast': { __esModule: true, default: () => toast },
            './engine': { connectDownloads: jest.fn(), refreshDownloads: async () => true, takeAdded: (id) => added.delete(id) },
            './renew': { __esModule: true, default: async ({ id, reason }) => void renewed.push([id, reason]) },
            './useDownloads': { __esModule: true, default: () => ({ films }) },
        });
        leave = () => slots.forEach((slot) => slot.cleanup?.());
        render = (...list) => {
            films = list;
            next = 0;
            DownloadsKeeper();
        };
    });

    // It looks at the list every few seconds until then.
    afterEach(() => leave());

    it('is told once when it fails on its way', () => {
        added.add('a');
        render(film('running'));
        render(film('failed'));
        render(film('failed'));
        expect(shown).toEqual(['DOWNLOADS_FAILED']);
    });

    it('is told also when it fails before the list shows it on its way', () => {
        render();
        added.add('a');
        render(film('failed'));
        render(film('failed'));
        expect(shown).toEqual(['DOWNLOADS_FAILED']);
    });

    it('is no news when it failed before the app was opened', () => {
        render(film('failed'));
        expect(shown).toEqual([]);
    });

    it('is told when it is here', () => {
        render(film('running'));
        render(film('ready'));
        expect(shown).toEqual(['DOWNLOADS_DONE']);
    });

    it('asks for another link when the internet is back', async () => {
        const lost = { ...film('failed'), reason: 'link' };
        render(film('running'));
        global.navigator = { onLine: false };
        render(lost);
        expect(renewed).toEqual([]);
        global.navigator = { onLine: true };
        await comeOnline();
        render(lost);
        render(lost);
        expect(renewed).toEqual([['a', 'link']]);
    });

    describe('whose server gives nothing', () => {
        // Only for the code of the app: jest measures with the real one.
        const minutes = (count) => Object.defineProperty(global, 'performance', { value: { now: () => count * 60 * 1000 }, configurable: true });
        const silent = (id = 'a') => ({ ...film('running', id), stalled: true });

        const timers = [];
        const { setTimeout, clearTimeout } = global;
        beforeEach(() => {
            minutes(0);
            timers.length = 0;
            global.setTimeout = (run, wait) => timers.push({ run, wait });
            global.clearTimeout = (id) => { if (id) timers[id - 1] = null; };
        });
        afterEach(() => Object.assign(global, { setTimeout, clearTimeout }));

        it('is looked at again when the time is over, though the list stays the same', () => {
            render(silent());
            const [timer] = timers;
            expect(timer.wait).toBe(3 * 60 * 1000);
            minutes(3);
            timer.run();
            render(...films);
            expect(renewed).toEqual([['a', 'link']]);
            expect(timers.filter(Boolean)).toEqual([]);
        });

        it('is not waited for when it is deleted', () => {
            render(silent());
            render();
            expect(timers.filter(Boolean)).toEqual([]);
        });

        it('asks for another link after some minutes, and only once', () => {
            render(silent());
            minutes(2.9);
            render(silent());
            expect(renewed).toEqual([]);
            minutes(3);
            render(silent());
            minutes(9);
            render(silent());
            expect(renewed).toEqual([['a', 'link']]);
        });

        it('is left alone while something comes, though its server breaks off every time', () => {
            for (let minute = 0; minute < 9; minute++) {
                minutes(minute);
                render({ ...silent(), done: minute * 1000 });
            }
            expect(renewed).toEqual([]);
            minutes(11);
            render({ ...silent(), done: 8000 });
            expect(renewed).toEqual([['a', 'link']]);
        });

        it('counts from the start when something came', () => {
            render(silent());
            minutes(2);
            render(film('running'));
            render(silent());
            minutes(4);
            render(silent());
            expect(renewed).toEqual([]);
        });
    });
});
