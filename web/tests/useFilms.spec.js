// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, it */

const loadSource = require('./loadSource');

const ENGLISH = 'http://127.0.0.1:11470/films/en/manifest.json';
const ARABIC = 'http://127.0.0.1:11470/films/ar/manifest.json';

describe('the pages that wait for films', () => {
    let slots;
    let next;
    let saved;
    let told;
    const same = (one, other) => one !== undefined && one.length === other.length && one.every((value, index) => value === other[index]);
    const react = {
        useRef: (current) => (slots[next++] ??= { current }),
        useState: (start) => {
            const slot = slots[next++] ??= { value: start };
            return [slot.value, (value) => { slot.value = typeof value === 'function' ? value(slot.value) : value; }];
        },
        useEffect: (effect, deps) => {
            const slot = slots[next++] ??= {};
            if (same(slot.deps, deps)) return;
            slot.cleanup?.();
            slot.deps = deps;
            slot.cleanup = effect();
        },
    };
    const engine = { base: 'http://127.0.0.1:11470/', ready: true, refused: false };
    const transport = { setFilms: async (address) => { told.push(address); return true; } };
    // Until nothing changes any more.
    const open = async (language) => {
        let round;
        for (let turn = 0; turn < 6; turn++) {
            next = 0;
            const { default: useFilms } = loadSource('src/common/Films/useFilms.ts', {
                react,
                'react-router': { useLocation: () => ({ pathname: '/' }) },
                'stremio/core': { useCore: () => ({ transport }) },
                'stremio/common/useModelState': () => ({ baseUrl: engine.base }),
                './engine': {
                    ...loadSource('src/common/Films/engine.ts', {}),
                    askEngine: async () => true,
                    getAddress: (language) => language.startsWith('ar') ? ARABIC : ENGLISH,
                    getLastAddress: () => saved,
                    saveAddress: (address) => { saved = address; },
                },
                './useEngine': () => engine,
            });
            round = useFilms(language);
            await new Promise((resolve) => setImmediate(resolve));
        }
        return round;
    };

    beforeEach(() => {
        slots = [];
        told = [];
        saved = null;
    });
    afterEach(() => slots.forEach(({ cleanup }) => cleanup?.()));

    it('are asked for once more when the last person had another language', async () => {
        saved = ARABIC;
        expect(await open('en-US')).toBe(1);
        expect([Array.from(new Set(told)), saved]).toEqual([[ENGLISH], ENGLISH]);
    });

    it('stay as they are when nothing changed, and at the first start', async () => {
        expect(await open('en-US')).toBe(0);
        slots = [];
        expect(await open('en-US')).toBe(0);
        expect(await open('ar-AR')).toBe(1);
        expect(saved).toBe(ARABIC);
    });
});
