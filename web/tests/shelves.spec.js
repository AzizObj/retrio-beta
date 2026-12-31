// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */

const loadSource = require('./loadSource');
const { getCount, getOpen, getOpening, getSmall, getTape, toShelves } = loadSource('src/routes/Library/Shelves/layout.ts');

const GAP = 8;
const WIDTH = 1716;
const OPEN = 716;
const TAPE = getTape(WIDTH, 13, GAP);
// The open tape takes the places of six.
const WIDE = getOpen(WIDTH, 13, TAPE, GAP, OPEN, OPEN);

describe('the shelves of the library', () => {
    it('puts as many tapes on a shelf as it is drawn with', () => {
        expect(getCount(WIDTH, 123.75, GAP)).toBe(13);
        expect(getCount(1410, 124, 7.5)).toBe(10);
        expect(getCount(1110, 124, 7.5)).toBe(8);
        expect(getCount(60, 124, GAP)).toBe(1);
        expect(TAPE).toBeCloseTo(124.62, 1);
    });

    it('fills the shelf from end to end', () => {
        expect(13 * TAPE + 12 * GAP).toBeCloseTo(WIDTH, 5);
    });

    it('opens the first seven towards the end of the shelf, and nothing before them moves', () => {
        for (let place = 0; place < 7; place++) {
            const { left, before, after } = getOpening(place, WIDTH, TAPE, GAP, WIDE);
            expect(left).toBeCloseTo(place * (TAPE + GAP), 5);
            expect(before).toBe(0);
            expect(after).toBeCloseTo(5 * (TAPE + GAP), 5);
        }
    });

    it('opens the last six towards the start, and nothing after them moves', () => {
        for (let place = 7; place < 13; place++) {
            const { left, before, after } = getOpening(place, WIDTH, TAPE, GAP, WIDE);
            expect(left + WIDE).toBeCloseTo(place * (TAPE + GAP) + TAPE, 5);
            expect(before).toBeCloseTo(-5 * (TAPE + GAP), 5);
            expect(after).toBeCloseTo(0, 5);
        }
    });

    it('keeps the open one on a shelf that is too narrow for either side', () => {
        const width = 1000;
        const tape = getTape(width, 7, GAP);
        const { left, before, after } = getOpening(3, width, tape, GAP, OPEN);
        // The tape after it gets half of what is left.
        expect(left).toBeCloseTo(width - OPEN - (width - OPEN) / 2, 5);
        expect(before).toBeLessThan(0);
        expect(after).toBeGreaterThan(0);
        // The tapes beside it touch it without going under it.
        expect(2 * (tape + GAP) + tape + before + GAP).toBeCloseTo(left, 5);
        expect(4 * (tape + GAP) + after - GAP).toBeCloseTo(left + OPEN, 5);
    });

    it('keeps a part of the tapes beside the open one in sight on every width', () => {
        for (let width = 560; width <= 2400; width += 7) {
            const count = getCount(width, 124, GAP);
            const tape = getTape(width, count, GAP);
            const wide = getOpen(width, count, tape, GAP, OPEN, OPEN * 0.85);
            for (let place = 0; place < count; place++) {
                const { left, before, after } = getOpening(place, width, tape, GAP, wide);
                expect(left).toBeGreaterThanOrEqual(0);
                expect(left + wide).toBeLessThanOrEqual(width + 1);
                if (place > 0) expect((place - 1) * (tape + GAP) + tape + before).toBeGreaterThan(tape / 4 - 1);
                if (place < count - 1) expect((place + 1) * (tape + GAP) + after).toBeLessThan(width - tape / 4 + 1);
            }
        }
    });

    it('keeps every tape in its line, and cuts none, on a shelf with room for whole places', () => {
        for (const width of [1200, 1410, WIDTH, 2076, 2410]) {
            const count = getCount(width, 124, GAP);
            const tape = getTape(width, count, GAP);
            const wide = getOpen(width, count, tape, GAP, OPEN, OPEN * 0.85);
            const places = (wide + GAP) / (tape + GAP);
            expect(places).toBeCloseTo(Math.round(places), 5);
            for (let place = 0; place < count; place++) {
                const { left, before, after } = getOpening(place, width, tape, GAP, wide);
                for (const slide of [left, before, after]) expect(slide / (tape + GAP)).toBeCloseTo(Math.round(slide / (tape + GAP)), 5);
            }
        }
    });

    it('lets the cover grow out of the poster of its tape', () => {
        expect(getSmall(124, 265, 15) * 265).toBeCloseTo(124 - 2 * 0.4 * 15, 5);
    });

    it('starts at the shelf when the open one is as wide as the shelf', () => {
        expect(getOpening(1, 500, 246, GAP, 500).left).toBe(0);
    });

    it('cuts the titles into shelves, and the last one can be short', () => {
        expect(toShelves([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
        expect(toShelves([], 13)).toEqual([]);
    });
});
