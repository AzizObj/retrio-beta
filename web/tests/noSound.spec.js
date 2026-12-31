// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, it, jest */

const loadSource = require('./loadSource');

describe('a computer without speakers', () => {
    let shown;
    let say;
    let render;

    beforeEach(() => {
        jest.useFakeTimers();
        shown = [];
        const slots = [];
        let next = 0;
        const react = {
            useState: (first) => {
                const slot = slots[next++] ??= { value: first };
                return [slot.value, (value) => { slot.value = value; }];
            },
            useEffect: (effect, deps) => {
                const slot = slots[next++] ??= { deps: null };
                if (slot.deps?.every((dep, index) => dep === deps[index])) return;
                slot.cleanup?.();
                slot.deps = deps;
                slot.cleanup = effect();
            },
        };
        const { default: watchSound } = loadSource('src/routes/Player/useNoSound.ts', {
            react,
            'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
            'stremio/common/Toast/useToast': { __esModule: true, default: () => ({ show: ({ title }) => shown.push(title) }) },
        });
        let listener;
        const shell = { active: true, send: jest.fn(), off: jest.fn(), on: (_name, called) => { listener = called; } };
        say = (data) => listener({ name: 'current-ao', data });
        render = (isPlaying) => {
            next = 0;
            watchSound(shell, isPlaying);
        };
    });

    afterEach(() => jest.useRealTimers());

    it('is told once while a film plays', () => {
        render(true);
        say('null');
        render(true);
        jest.advanceTimersByTime(2999);
        expect(shown).toEqual([]);
        jest.advanceTimersByTime(1);
        render(true);
        jest.advanceTimersByTime(60000);
        expect(shown).toEqual(['PLAYER_NO_SOUND']);
    });

    it('is no news when another device takes the sound, or nothing plays', () => {
        render(true);
        say('null');
        render(true);
        jest.advanceTimersByTime(1000);
        say('wasapi');
        render(true);
        jest.advanceTimersByTime(60000);
        say('null');
        render(false);
        jest.advanceTimersByTime(60000);
        expect(shown).toEqual([]);
    });

    it('is not a film that has no sound at all', () => {
        render(true);
        say(null);
        render(true);
        jest.advanceTimersByTime(60000);
        expect(shown).toEqual([]);
    });
});
