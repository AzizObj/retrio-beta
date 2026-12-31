// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

const { isBadText, readText } = loadSource('src/common/Subtitles/checkText.ts');

const FILM = 7200;
const spoken = (count, { from = 60, to = 6700, text = 'وين رحت أمس يا سالم' } = {}) => Array.from({ length: count }, (_, index) => {
    const start = from + (to - from) * index / count;
    return { start, end: start + 2, text };
});
const read = (lines, language = 'ara') => readText(lines, language);
const whole = [read(spoken(1200)), read(spoken(1100, { to: 6650 })), read(spoken(1500))];

describe('the text of a subtitle', () => {
    it('is fine when it has the whole film in its own letters', () => {
        expect(isBadText(read(spoken(1200)), whole, FILM)).toBe(false);
        expect(isBadText(read(spoken(1200)), [], FILM)).toBe(false);
        // Whoever divides the lines another way has fewer of them.
        expect(isBadText(read(spoken(800)), whole, FILM)).toBe(false);
        expect(isBadText(read(spoken(1200, { text: 'Where were you?' }), 'eng'), [], FILM)).toBe(false);
    });

    it('has one half of the film', () => {
        const half = read(spoken(600, { to: 3400 }));
        expect(isBadText(half, whole, FILM)).toBe(true);
        expect(isBadText(half, [], FILM)).toBe(true);
        // Nobody talks in the second half of this film, and all of them say so.
        const quiet = [read(spoken(300, { to: 5000 })), read(spoken(280, { to: 4990 }))];
        expect(isBadText(read(spoken(290, { to: 4980 })), quiet, FILM)).toBe(false);
    });

    it('has only the lines in another language', () => {
        const forced = read(spoken(40));
        expect(isBadText(forced, whole, FILM)).toBe(true);
        expect(isBadText(forced, [], FILM)).toBe(true);
    });

    it('has a hole that the others do not have', () => {
        const hole = spoken(1200).filter(({ start }) => start < 2000 || start > 3500);
        expect(isBadText(read(hole), whole, FILM)).toBe(true);
        expect(isBadText(read(hole), [], FILM)).toBe(false);
    });

    it('cannot be read', () => {
        expect(isBadText(read(spoken(1200, { text: 'æíä ÑÍÊ ÃãÓ íÇ ÓÇáã' })), whole, FILM)).toBe(true);
        expect(isBadText(read(spoken(1200, { text: 'وين رح\uFFFD أم\uFFFD يا سالم' })), whole, FILM)).toBe(true);
        expect(isBadText(read(spoken(1200, { text: '???? ?? ????' })), whole, FILM)).toBe(true);
        expect(isBadText(read(spoken(1200, { text: 'Je n?ai pas vu l?homme' }), 'fra'), [], FILM)).toBe(true);
        expect(isBadText(read([]), whole, FILM)).toBe(true);
    });

    it('is of another language than it says, or of two', () => {
        expect(isBadText(read(spoken(1200, { text: 'Where were you?' })), whole, FILM)).toBe(true);
        expect(isBadText(read(spoken(1200, { text: 'وين كنت أمس؟ Where were you?' })), whole, FILM)).toBe(false);
        expect(isBadText(read(spoken(1200, { text: 'Where were you?' }), 'xyz'), [], FILM)).toBe(false);
    });

    it('is not judged by its length when that of the video is not known, or short', () => {
        expect(isBadText(read(spoken(5, { to: 100 })), [], null)).toBe(false);
        expect(isBadText(read(spoken(5, { from: 0, to: 60 })), [], 300)).toBe(false);
    });
});
