// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const { INTERFACE_SCALES } = require('../src/common/CONSTANTS');
const { default: names } = require('./loadSource')('src/common/CustomInterface/translations.ts');
const { getLargestScale: getLargest, getZoom, normalizeInterfaceScale } = require('./loadSource')('src/common/interfaceScale.ts', { './CONSTANTS': require('../src/common/CONSTANTS') });

const getLargestScale = (width, height, screen = width) => getLargest(width, height, screen);
// The letters on the screen, as App/styles.less draws them on a page with this zoom.
const lettersAt = (scale, width) => {
    const zoom = getZoom(scale, width) / 100;
    return zoom * Math.min(Math.max(10.67 + 0.002083 * width / zoom, 14), 18);
};

describe('the largest zoom of a window', () => {
    it('leaves every page the room it is drawn for', () => {
        expect(getLargestScale(1000, 600)).toBe(100);
        expect(getLargestScale(1280, 720)).toBe(110);
        expect(getLargestScale(1920, 1080)).toBe(160);
        expect(getLargestScale(2560, 1440)).toBe(160);
        // The page of a wide screen is zoomed in further, so a low window there has less room.
        expect(getLargestScale(3840, 1000)).toBe(140);
    });

    it('makes the letters as much larger as the number says, on every screen', () => {
        [1280, 1366, 1600, 1920, 2560, 3440, 3840, 5120, 7680].forEach((width) => {
            expect(getZoom(100, width)).toBe(100);
            INTERFACE_SCALES.forEach((scale) => {
                expect(Math.abs(lettersAt(scale, width) / lettersAt(100, width) * 100 - scale)).toBeLessThan(1);
                // What the shell of the app takes.
                expect(getZoom(scale, width)).toBeGreaterThanOrEqual(75);
                expect(getZoom(scale, width)).toBeLessThanOrEqual(225);
            });
        });
    });

    it('counts the side with less room', () => {
        expect(getLargestScale(1300, 670)).toBe(getLargestScale(1110, 900));
    });

    it('goes up by about an eighth every time, and every size has its name in both languages', () => {
        INTERFACE_SCALES.slice(1).forEach((scale, index) => {
            const step = scale / INTERFACE_SCALES[index];
            expect(step).toBeGreaterThan(1.09);
            expect(step).toBeLessThan(1.15);
        });
        ['en-US', 'ar-AR'].forEach((language) => {
            const said = INTERFACE_SCALES.map((scale) => names[language]['UI_SIZE_' + scale]);
            expect(new Set(said).size).toBe(INTERFACE_SCALES.length);
            expect(said).not.toContain(undefined);
        });
    });

    it('keeps a size that is offered, and what was on the screen for one that is not any more', () => {
        INTERFACE_SCALES.forEach((scale) => expect(normalizeInterfaceScale(scale)).toBe(scale));
        expect([75, 80, 120, 130, 150, 170].map(normalizeInterfaceScale)).toEqual([90, 90, 110, 125, 140, 140]);
        expect(normalizeInterfaceScale(undefined)).toBe(100);
    });

    it('never makes the interface smaller than its own size', () => {
        expect(getLargestScale(400, 300)).toBe(100);
    });
});
