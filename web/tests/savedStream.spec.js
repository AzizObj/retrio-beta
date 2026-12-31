// Copyright (C) 2026 The Noir Authors

/* global describe, test, expect */

const loadSource = require('./loadSource');
const { getStreamAddon, getStreamSegment } = loadSource('src/common/savedStreamLink.ts');

describe('saved player link parsing', () => {
    test('reads hash and path player links', () => {
        expect(getStreamSegment('#/player/abc/xyz')).toBe('abc');
        expect(getStreamSegment('/player/abc/xyz')).toBe('abc');
    });

    test('decodes encoded segments and rejects missing or malformed links', () => {
        expect(getStreamSegment('#/player/a%2Fb')).toBe('a/b');
        expect(getStreamSegment(null)).toBeNull();
        expect(getStreamSegment('garbage')).toBeNull();
        expect(getStreamSegment('/player/a%ZZ')).toBeNull();
    });

    test('knows the add-on that gave the source', () => {
        const addon = 'https://a.example/key/manifest.json';
        expect(getStreamAddon(`#/player/abc/${encodeURIComponent(addon)}/meta/movie/tt1/tt1`)).toBe(addon);
        expect(getStreamAddon('#/player/abc')).toBeNull();
        expect(getStreamAddon('#/player/abc?a=1/b')).toBeNull();
        expect(getStreamAddon(null)).toBeNull();
    });
});
