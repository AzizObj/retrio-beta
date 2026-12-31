// Copyright (C) 2026 The Noir Authors

/* global afterEach, describe, expect, test */

const loadSource = require('./loadSource');

const isPageCovered = loadSource('src/common/closesFirst.ts').default;
const cover = (...parts) => ({ contains: (part) => parts.includes(part) });
const show = (...covers) => { global.document = { querySelectorAll: () => covers }; };

describe('what Escape closes first', () => {
    const { document } = global;
    afterEach(() => { global.document = document; });

    test('is the page when nothing is open over it', () => {
        show();
        expect(isPageCovered()).toBe(false);
        expect(isPageCovered('menu')).toBe(false);
    });

    test('is whatever is open over the page', () => {
        show(cover());
        expect(isPageCovered()).toBe(true);
        expect(isPageCovered('menu')).toBe(true);
    });

    test('is a menu before the drawer that it is in', () => {
        show(cover('menu'));
        expect(isPageCovered('menu')).toBe(false);
    });

    test('is a menu in the window that opened last, whatever lies under that', () => {
        show(cover(), cover('menu'));
        expect(isPageCovered('menu')).toBe(false);
        show(cover('menu'), cover());
        expect(isPageCovered('menu')).toBe(true);
    });
});
