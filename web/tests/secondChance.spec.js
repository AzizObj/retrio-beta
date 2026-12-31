// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, it, jest */

const loadSource = require('./loadSource');

describe('what could not be had', () => {
    let online;
    let slots;
    let next;
    let active;
    let tryAgain;
    const react = {
        useRef: (current) => (slots[next++] ??= { current }),
        useEffect: (effect, deps) => {
            const slot = slots[next++] ??= { deps: null };
            if (slot.deps?.every((dep, index) => dep === deps[index])) return;
            slot.cleanup?.();
            slot.deps = deps;
            slot.cleanup = effect();
        },
    };
    const render = (hasFailed, byItself) => {
        next = 0;
        const { default: useSecondChance } = loadSource('src/common/useSecondChance.ts', { react, './useRouteFocused': { useRouteActive: () => active } });
        useSecondChance(hasFailed, tryAgain, byItself);
    };

    beforeEach(() => {
        online = new Set();
        slots = [];
        active = true;
        tryAgain = jest.fn();
        global.window = {
            addEventListener: (_, listener) => online.add(listener),
            removeEventListener: (_, listener) => online.delete(listener),
        };
    });

    afterEach(() => {
        delete global.window;
        jest.useRealTimers();
    });

    it('is asked for from time to time by a page that stands there without it', () => {
        jest.useFakeTimers();
        const failAfter = (seconds) => {
            render(true, true);
            jest.advanceTimersByTime(seconds * 1000 - 1);
            const before = tryAgain.mock.calls.length;
            jest.advanceTimersByTime(1);
            render(false, true);
            return tryAgain.mock.calls.length - before;
        };
        expect([8, 30, 90, 90].map(failAfter)).toEqual([1, 1, 1, 1]);
        // Nobody asks while the person is somewhere else, and with them it begins again.
        render(true, true);
        active = false;
        render(true, true);
        jest.advanceTimersByTime(600 * 1000);
        expect(tryAgain).toHaveBeenCalledTimes(4);
        active = true;
        render(true, true);
        expect(tryAgain).toHaveBeenCalledTimes(5);
        render(false, true);
        expect(failAfter(30)).toBe(1);
        // A picture waits for the person or the internet.
        render(true, false);
        jest.advanceTimersByTime(600 * 1000);
        expect(tryAgain).toHaveBeenCalledTimes(6);
    });

    it('is asked for also when the page never stops to be without it', () => {
        jest.useFakeTimers();
        render(true, true);
        const asked = [8, 30, 90, 90].map((seconds) => {
            jest.advanceTimersByTime(seconds * 1000);
            render(true, true);
            return tryAgain.mock.calls.length;
        });
        expect(asked).toEqual([1, 2, 3, 4]);
        render(false, true);
        jest.advanceTimersByTime(600 * 1000);
        expect(tryAgain).toHaveBeenCalledTimes(4);
    });

    it('is asked for again when the internet is back', () => {
        render(false);
        expect(online.size).toBe(0);
        render(true);
        online.forEach((listener) => listener());
        expect(tryAgain).toHaveBeenCalledTimes(1);
        render(false);
        expect(online.size).toBe(0);
    });

    it('is asked for once each time that the person comes back', () => {
        render(true);
        active = false;
        render(true);
        expect(online.size).toBe(0);
        active = true;
        render(true);
        expect(tryAgain).toHaveBeenCalledTimes(1);
        // It fails again, and that alone does not ask a third time.
        render(false);
        render(true);
        expect(tryAgain).toHaveBeenCalledTimes(1);
    });

    it('is still asked for when the internet comes back after the person did', () => {
        active = false;
        render(true);
        active = true;
        render(true);
        expect(tryAgain).toHaveBeenCalledTimes(1);
        expect(online.size).toBe(1);
        online.forEach((listener) => listener());
        expect(tryAgain).toHaveBeenCalledTimes(2);
    });

    it('leaves what did come alone', () => {
        render(false);
        active = false;
        render(false);
        active = true;
        render(false);
        expect(tryAgain).not.toHaveBeenCalled();
    });
});
