// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */

const loadSource = require('./loadSource');
const cutText = loadSource('src/common/cutText.ts').default;

const upTo = (length) => (text) => text.length <= length;

describe('a text that is too long', () => {
    it('stays whole when it fits', () => {
        expect(cutText('The Bear', upTo(8))).toBe('The Bear');
    });

    it('ends after a whole word, with nothing hanging on it', () => {
        expect(cutText('The Lord of the Rings: The Rings of Power', upTo(28))).toBe('The Lord of the Rings: The…');
        expect(cutText('The Lord of the Rings: The Rings of Power', upTo(24))).toBe('The Lord of the Rings…');
        expect(cutText('one two three', upTo(8))).toBe('one two…');
    });

    it('is cut inside a word that has no room of its own', () => {
        expect(cutText('Supercalifragilistic', upTo(6))).toBe('Super…');
    });

    it('is an ellipsis at the least', () => {
        expect(cutText('Up', () => false)).toBe('…');
    });
});
