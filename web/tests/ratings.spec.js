// Copyright (C) 2026 The Noir Authors

const loadSource = require('./loadSource');

// What the page has outside of a test.
const storage = new Map();
global.localStorage = {
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => { storage.set(key, value); },
    removeItem: (key) => { storage.delete(key); },
};

const { FRESH, hasRatings, imdbIdOf, isImdbId, kindOf, parseRatings } = loadSource('src/common/Ratings/parse.ts');
const { forget, keep, readCached } = loadSource('src/common/Ratings/cache.ts');
const { cleanKey } = loadSource('src/common/Ratings/key.ts');
const { SOURCES, cleanShown, getShown, setShown } = loadSource('src/common/Ratings/shown.ts');
const { fetchAccount, fetchRatings, isMdblistError } = loadSource('src/common/Ratings/mdblist.ts');

const HOUR = 60 * 60 * 1000;
const ID = 'tt0111161';

// The shape that MDBList sends for one title.
const answer = (ratings) => ({ title: 'The Shawshank Redemption', ratings });

// What MDBList answered for The Odyssey on 2026-12-15, the scores only.
const ODYSSEY = 'tt33764258';
const odyssey = answer([
    { source: 'imdb', value: 8.3, score: 83, votes: 625108, url: 9 },
    { source: 'metacritic', value: 88, score: 88, votes: 63, url: '/the-odyssey-2026' },
    { source: 'metacriticuser', value: null, score: null, votes: null, url: null },
    { source: 'trakt', value: 86, score: 86, votes: 40843, url: null },
    { source: 'tomatoes', value: 94, score: 94, votes: 519, url: '/m/the_odyssey_2026', fresh: 1 },
    { source: 'popcorn', value: 96, score: 96, votes: 25000, url: '/m/the_odyssey_2026' },
    { source: 'tmdb', value: 80, score: 80, votes: 6061, url: null },
    { source: 'letterboxd', value: 4.3, score: 86, votes: 5021916, url: '/film/the-odyssey-2026/' },
    { source: 'rogerebert', value: 4, score: null, votes: null, url: 'the-odyssey-christopher-nolan-matt-damon-film-review-2026' },
    { source: 'myanimelist', value: null, score: null, votes: null, url: null },
]);

describe('ratings', () => {
    test('finds the IMDb number of a title in its link', () => {
        expect(imdbIdOf('https://imdb.com/title/tt0111161/')).toBe(ID);
        expect(imdbIdOf('https://imdb.com/title/tt0111161')).toBe(ID);
        expect(imdbIdOf('https://imdb.com/name/nm0000209/')).toBe(null);
        expect(imdbIdOf(undefined)).toBe(null);
        expect(isImdbId('tt12')).toBe(false);
        expect(isImdbId('kitsu:1')).toBe(false);
    });

    // MDBList refuses the kind "any" for an IMDb number.
    test('asks for a movie or a show, and for nothing else', () => {
        expect(kindOf('movie')).toBe('movie');
        expect(kindOf('series')).toBe('show');
        expect(kindOf('channel')).toBe(null);
        expect(kindOf('tv')).toBe(null);
        expect(kindOf(null)).toBe(null);
    });

    test('reads a real answer of MDBList, with the paths of the pages on their sites', () => {
        expect(parseRatings(odyssey, ODYSSEY)).toEqual({
            imdb: { rating: '8.3', url: `https://www.imdb.com/title/${ODYSSEY}/` },
            tomatoes: { percent: 94, url: 'https://www.rottentomatoes.com/m/the_odyssey_2026' },
            letterboxd: { stars: 4.3, url: 'https://letterboxd.com/film/the-odyssey-2026/' },
            trakt: { percent: 86, url: `https://trakt.tv/search/imdb/${ODYSSEY}` },
        });
    });

    test('reads full links too, and leaves out the scores that the app does not show', () => {
        const ratings = parseRatings(answer([
            { source: 'imdb', value: 9.3, score: 93, votes: 3000000 },
            { source: 'letterboxd', value: 4.56, score: 91, votes: 2000000, url: 'https://letterboxd.com/film/the-shawshank-redemption/' },
            { source: 'tomatoes', value: 89, score: 89, votes: 150, url: 'https://www.rottentomatoes.com/m/shawshank_redemption' },
            { source: 'popcorn', value: 98, score: 98, votes: 250000 },
            { source: 'metacritic', value: 82, score: 82 },
        ]), ID);
        expect(ratings).toEqual({
            imdb: { rating: '9.3', url: `https://www.imdb.com/title/${ID}/` },
            tomatoes: { percent: 89, url: 'https://www.rottentomatoes.com/m/shawshank_redemption' },
            letterboxd: { stars: 4.6, url: 'https://letterboxd.com/film/the-shawshank-redemption/' },
            trakt: null,
        });
        expect(hasRatings(ratings)).toBe(true);
    });

    test('takes numbers sent as text, and leaves out the scores that are missing', () => {
        const ratings = parseRatings(answer([
            { source: 'letterboxd', value: '3.8', score: null },
            { source: 'tomatoes', value: 'N/A', score: '' },
            { source: 'trakt', value: '', score: null },
        ]), ID);
        expect(ratings.letterboxd).toEqual({ stars: 3.8, url: `https://letterboxd.com/imdb/${ID}/` });
        expect(ratings.tomatoes).toBe(null);
        expect(ratings.trakt).toBe(null);
    });

    test('turns the Letterboxd score into stars when the stars are missing', () => {
        expect(parseRatings(answer([{ source: 'letterboxd', value: null, score: 76 }]), ID).letterboxd.stars).toBe(3.8);
    });

    test('shows nothing for an answer that cannot be read, or that has only other scores', () => {
        [null, 'text', {}, { ratings: 'none' }, { ratings: [null, 4, { source: 'tomatoes', value: 140 }, { source: 'popcorn', value: 90 }] }].forEach((response) => {
            expect(hasRatings(parseRatings(response, ID))).toBe(false);
        });
    });

    test('opens only the pages of their own sites', () => {
        const ratings = parseRatings(answer([
            { source: 'letterboxd', value: 4, url: 'https://evil.example/letterboxd.com' },
            { source: 'tomatoes', value: 70, url: 'http://www.rottentomatoes.com/m/x' },
        ]), ID);
        expect(ratings.letterboxd.url).toBe(`https://letterboxd.com/imdb/${ID}/`);
        expect(ratings.tomatoes.url).toBe(null);
        ['javascript:alert(1)', '//evil.example/m/x', 'https://rottentomatoes.com.evil.example/m/x'].forEach((url) => {
            expect(parseRatings(answer([{ source: 'tomatoes', value: 70, url }]), ID).tomatoes.url).toBe(null);
        });
    });

    test('calls a score fresh from 60%', () => {
        expect(FRESH).toBe(60);
    });

    test('keeps the scores for three days, and a title with none for one day', () => {
        forget();
        const now = Date.UTC(2026, 11, 15);
        const ratings = { imdb: null, tomatoes: null, letterboxd: { stars: 4, url: 'https://letterboxd.com/imdb/tt0111161/' }, trakt: null };
        keep(ID, ratings, now);
        keep('tt0000001', null, now);
        expect(readCached(ID, now + 71 * HOUR)).toEqual(ratings);
        expect(readCached(ID, now + 73 * HOUR)).toBe(undefined);
        expect(readCached('tt0000001', now + 23 * HOUR)).toBe(null);
        expect(readCached('tt0000001', now + 25 * HOUR)).toBe(undefined);
        expect(readCached('tt9999999', now)).toBe(undefined);
    });

    test('asks again for a title that was kept without the score of IMDb', () => {
        forget();
        const now = Date.UTC(2026, 11, 15);
        keep(ID, { tomatoes: { percent: 91, url: null }, letterboxd: null, trakt: null }, now);
        expect(readCached(ID, now + HOUR)).toBe(undefined);
    });

    test('writes the score of IMDb with one digit after the point, and only one of ten', () => {
        const read = (value) => parseRatings(answer([{ source: 'imdb', value }]), ID).imdb?.rating ?? null;
        expect([8, '7.25', 10, 83, 0, null, 'N/A'].map(read)).toEqual(['8.0', '7.3', '10.0', null, null, null, null]);
    });

    test('keeps at most 500 titles, the newest ones', () => {
        forget();
        const now = Date.UTC(2026, 11, 15);
        for (let index = 0; index < 505; index++) keep(`tt${String(index).padStart(7, '0')}`, null, now + index);
        const kept = JSON.parse(storage.get('mdblist-ratings'));
        expect(Object.keys(kept)).toHaveLength(500);
        expect(readCached('tt0000000', now + 505)).toBe(undefined);
        expect(readCached('tt0000504', now + 505)).toBe(null);
    });

    describe('the answers of MDBList', () => {
        const answerWith = (status, body = {}, headers = {}) => {
            global.fetch = jest.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status, headers })));
        };
        const failureOf = (promise) => promise.then(() => 'none', (error) => isMdblistError(error) ? [error.failure, error.retryAfter] : 'other');

        afterEach(() => {
            delete global.fetch;
        });

        // The tests run the code as the build makes it, old JavaScript, where a class made from Error loses its name.
        test('tells a refused key, a limit and no answer apart', async () => {
            answerWith(401, { error: 'Invalid API key' });
            await expect(failureOf(fetchRatings('k', 'movie', ID))).resolves.toEqual(['key', null]);
            answerWith(403, { error: 'Blocked' });
            await expect(failureOf(fetchAccount('k'))).resolves.toEqual(['key', null]);
            answerWith(429, { error: 'Too many' }, { 'Retry-After': '30' });
            await expect(failureOf(fetchRatings('k', 'movie', ID))).resolves.toEqual(['limit', 30]);
            answerWith(429, { error: 'Too many' }, { 'Retry-After': '0' });
            await expect(failureOf(fetchRatings('k', 'movie', ID))).resolves.toEqual(['limit', 0]);
            answerWith(429, { error: 'Too many' });
            await expect(failureOf(fetchRatings('k', 'movie', ID))).resolves.toEqual(['limit', null]);
            answerWith(429, { error: 'Too many' }, { 'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT' });
            await expect(failureOf(fetchRatings('k', 'movie', ID))).resolves.toEqual(['limit', null]);
            answerWith(500);
            await expect(failureOf(fetchRatings('k', 'movie', ID))).resolves.toEqual(['network', null]);
            global.fetch = jest.fn(() => Promise.reject(new TypeError('Failed to fetch')));
            await expect(failureOf(fetchRatings('k', 'movie', ID))).resolves.toEqual(['network', null]);
        });

        test('asks for the title by its IMDb number, and reads the answer', async () => {
            answerWith(200, answer([{ source: 'tomatoes', value: 91 }]));
            await expect(fetchRatings('k', 'movie', ID)).resolves.toEqual({ imdb: null, tomatoes: { percent: 91, url: null }, letterboxd: null, trakt: null });
            expect(global.fetch.mock.calls[0][0]).toBe(`https://api.mdblist.com/imdb/movie/${ID}?apikey=k`);
            answerWith(404, { error: 'Not found' });
            await expect(fetchRatings('k', 'movie', ID)).resolves.toBe(null);
        });

        test('reads how much of the day is used', async () => {
            answerWith(200, { username: 'someone', api_requests: 1000, api_requests_count: 37 });
            await expect(fetchAccount('k')).resolves.toEqual({ name: 'someone', used: 37, limit: 1000 });
            answerWith(200, { api_requests: 'many' });
            await expect(fetchAccount('k')).resolves.toEqual({ name: null, used: null, limit: null });
        });
    });

    test('shows all three until the person chooses, in the order of the page', () => {
        expect(SOURCES).toEqual(['tomatoes', 'letterboxd', 'trakt']);
        expect(cleanShown(null)).toEqual(SOURCES);
        expect(cleanShown('text')).toEqual(SOURCES);
        expect(cleanShown([])).toEqual([]);
        expect(cleanShown(['trakt', 'popcorn', 'tomatoes'])).toEqual(['tomatoes', 'trakt']);
    });

    test('keeps the choice in the order of the page', () => {
        expect(getShown()).toEqual(SOURCES);
        setShown('letterboxd', false);
        expect(getShown()).toEqual(['tomatoes', 'trakt']);
        setShown('tomatoes', false);
        setShown('letterboxd', true);
        expect(getShown()).toEqual(['letterboxd', 'trakt']);
        expect(JSON.parse(storage.get('mdblist-shown'))).toEqual(['letterboxd', 'trakt']);
    });

    test('accepts a key with the spaces around it, and nothing else', () => {
        expect(cleanKey('  abcdef0123456789abcdef  ')).toBe('abcdef0123456789abcdef');
        expect(cleanKey('short')).toBe(null);
        expect(cleanKey('https://mdblist.com/preferences/')).toBe(null);
        expect(cleanKey('')).toBe(null);
    });
});
