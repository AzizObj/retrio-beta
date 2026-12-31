// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');
const { default: isLink } = loadSource('src/common/isLink.ts');

describe('isLink', () => {
    it.each([
        'magnet:?xt=urn:btih:75f90d98633e7955df019d471fd16368a87307fc',
        '  https://example.com/film.mp4 ',
        'HTTP://example.com/film.mkv',
    ])('plays %s', (text) => expect(isLink(text)).toBe(true));

    it.each(['', 'magnet', 'https://', 'The Magnetic Man', 'http', 'تشيرنوبل'])('looks for "%s"', (text) => expect(isLink(text)).toBe(false));
});
