// Copyright (C) 2026 The Noir Authors

const loadSource = require('./loadSource');

const { default: placePeek, peekWidth } = loadSource('src/components/PeekCard/placePeek.ts');

const REM = 16;
const VIEW = { left: 0, top: 0, width: 1920, height: 1000 };
const poster = (left, top) => ({ left, top, width: 224, height: 374 });

describe('the card over a poster', () => {
    test('is 1.7 posters wide, between 20 and 27 rem, and never wider than the window', () => {
        expect(peekWidth(poster(0, 0), VIEW.width, REM)).toBeCloseTo(224 * 1.7);
        expect(peekWidth({ ...poster(0, 0), width: 100 }, VIEW.width, REM)).toBe(20 * REM);
        expect(peekWidth({ ...poster(0, 0), width: 400 }, VIEW.width, REM)).toBe(27 * REM);
        expect(peekWidth(poster(0, 0), 300, REM)).toBe(300 - 2 * 0.75 * REM);
    });

    test('is centered on its poster, and grows out of its center', () => {
        const place = placePeek(poster(800, 300), { width: 380, height: 440 }, VIEW, REM);
        expect(place.left).toBe(800 + 112 - 190);
        expect(place.top).toBe(300 + 187 - 220);
        expect(place.originX).toBe(190);
        expect(place.originY).toBe(220);
    });

    test('stays inside the window at its edges, still growing out of the poster', () => {
        const first = placePeek(poster(20, 300), { width: 380, height: 440 }, VIEW, REM);
        expect(first.left).toBe(12);
        expect(first.originX).toBe(20 + 112 - 12);
        const last = placePeek(poster(1880, 300), { width: 380, height: 440 }, VIEW, REM);
        expect(last.left).toBe(1920 - 12 - 380);
        const low = placePeek(poster(800, 850), { width: 380, height: 440 }, VIEW, REM);
        expect(low.top).toBe(1000 - 12 - 440);
        const high = placePeek(poster(800, -200), { width: 380, height: 440 }, VIEW, REM);
        expect(high.top).toBe(12);
    });

    test('stays beside the bars of the page', () => {
        const page = { left: 96, top: 80, width: 1824, height: 920 };
        const place = placePeek(poster(100, 90), { width: 380, height: 440 }, page, REM);
        expect(place.left).toBe(96 + 12);
        expect(place.top).toBe(80 + 12);
        expect(place.originX).toBe(100 + 112 - 108);
    });

    test('keeps to the top of a window lower than the card', () => {
        expect(placePeek(poster(800, 100), { width: 380, height: 900 }, { left: 0, top: 0, width: 1920, height: 600 }, REM).top).toBe(12);
    });
});
