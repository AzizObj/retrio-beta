// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

const { getSharper } = loadSource('src/common/sharperPicture.ts');

describe('The same picture with more points', () => {
    it('is known for the pictures of TMDB', () => {
        expect(getSharper('https://image.tmdb.org/t/p/w1280/a.jpg')).toBe('https://image.tmdb.org/t/p/original/a.jpg');
        expect(getSharper('https://image.tmdb.org/t/p/w500/a.jpg')).toBe('https://image.tmdb.org/t/p/w780/a.jpg');
    });

    it('is not made up for anything else', () => {
        for (const url of [
            'https://image.tmdb.org/t/p/original/a.jpg',
            'https://image.tmdb.org/t/p/w780/a.jpg',
            // The large one of Metahub can be another picture.
            'https://images.metahub.space/background/medium/tt1/img',
            'https://a.test/?of=https://image.tmdb.org/t/p/w1280/a.jpg',
            '',
            null,
            undefined,
        ]) expect(getSharper(url)).toBeNull();
    });
});
