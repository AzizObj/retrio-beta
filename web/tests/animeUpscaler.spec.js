// Copyright (C) 2026 The Noir Authors

const loadSource = require('./loadSource');

const { default: isAnimation } = loadSource('src/common/AnimeUpscaler/isAnimation.ts');

const genres = (...names) => ({ id: 'tt0000001', type: 'series', links: names.map((name) => ({ name, category: 'Genres' })) });

describe('which videos the upscaler is for', () => {
    it('knows the genre, also in other languages', () => {
        expect(isAnimation(genres('Action', 'Animation'))).toBe(true);
        expect(isAnimation(genres('Anime'))).toBe(true);
        expect(isAnimation(genres('أكشن', 'أنمي'))).toBe(true);
        expect(isAnimation(genres('Crime', 'Drama'))).toBe(false);
    });

    it('knows catalogs that only have anime', () => {
        expect(isAnimation({ id: 'kitsu:7442', type: 'series' })).toBe(true);
        expect(isAnimation({ id: 'mal:16498', type: 'series' })).toBe(true);
        expect(isAnimation({ id: 'something', type: 'anime' })).toBe(true);
        expect(isAnimation({ id: 'malcolm', type: 'series' })).toBe(false);
    });

    it('does not care about the names of people', () => {
        expect(isAnimation({ id: 'tt1', type: 'movie', links: [{ name: 'Animal Logic', category: 'Cast' }] })).toBe(false);
        expect(isAnimation(null)).toBe(false);
        expect(isAnimation({})).toBe(false);
    });
});
