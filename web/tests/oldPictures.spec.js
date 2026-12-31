// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');
const { withoutOldPicture } = loadSource('src/common/Films/oldPictures.ts');
const { isWithoutFilms } = loadSource('src/common/Films/useFilmsProblem.ts', {
    'react-i18next': {},
    './engine': loadSource('src/common/Films/engine.ts', {}),
    './useEngine': {},
});
const { default: isUnanswered } = loadSource('src/routes/Details/isUnanswered.ts');

describe('a title that did not come', () => {
    const env = (message) => ({ type: 'Env', content: { code: 1, message } });

    it('is asked for again only when that can change something', () => {
        expect(isUnanswered(env('Failed to fetch: Unexpected HTTP status code 502'))).toBe(true);
        expect(isUnanswered(env('Failed to fetch: TypeError'))).toBe(true);
        expect(isUnanswered(env('Failed to fetch: Unexpected HTTP status code 404'))).toBe(false);
        for (const other of [{ type: 'EmptyContent' }, { type: 'UnexpectedResponse', content: 'x' }, 'EmptyContent']) expect(isUnanswered(other)).toBe(false);
    });
});

describe('a picture that was saved before', () => {
    it('is not asked for at the server that is not asked any more', () => {
        for (const url of ['https://images.metahub.space/poster/small/tt1/img', 'http://live.metahub.space/logo/medium/tt1/img', 'https://metahub.space/a', 'HTTPS://IMAGES.METAHUB.SPACE/a',
            'http://www.strem.io/images/addons/opensubtitles-logo.png', 'https://strem.io/a.png', 'https://www.stremio.com/website/a.svg']) {
            expect([url, withoutOldPicture(url)]).toEqual([url, null]);
        }
    });

    it('stays when it is from anywhere else', () => {
        for (const url of ['https://image.tmdb.org/t/p/w500/a.jpg', 'https://example.com/?from=https://images.metahub.space/a', 'https://metahub.space.example.com/a', 'https://notmetahub.space/a',
            'https://opensubtitles-v3.strem.io/logo.png', 'https://www.strem.io.example/a.png', 'https://mystremio.com/a.png', '', null, undefined]) {
            expect(withoutOldPicture(url)).toBe(url);
        }
    });
});

describe('a list of our own films', () => {
    const list = (content, id = 'com.linvo.cinemeta') => ({ addon: { manifest: { id } }, content });

    it('is known by its address too, also with something behind it', () => {
        const at = (base) => isWithoutFilms({ request: { base }, content: { type: 'Err', content: { type: 'Env' } } });
        for (const base of ['https://v3-cinemeta.strem.io/manifest.json', 'https://v3-cinemeta.strem.io/manifest.json?version=3']) expect(at(base)).toBe(true);
        for (const base of ['https://v3-cinemeta.strem.io.example/manifest.json', 'https://v3-channels.strem.io/manifest.json', 'x']) expect(at(base)).toBe(false);
    });

    it('is missing when it did not come, and not when it is empty', () => {
        expect(isWithoutFilms(list({ type: 'Err', content: { type: 'Env' } }))).toBe(true);
        for (const other of [list({ type: 'Err', content: 'EmptyContent' }), list({ type: 'Ready', content: [] }), list({ type: 'Loading' }), list(null), list({ type: 'Err' }, 'another'), {}]) {
            expect(isWithoutFilms(other)).toBe(false);
        }
    });

    it('is known by its address where it comes without the add-on', () => {
        const page = (base) => ({ request: { base }, content: { type: 'Err', content: 'Env: status code 403' } });
        expect(isWithoutFilms(page('https://v3-cinemeta.strem.io/manifest.json'))).toBe(true);
        expect(isWithoutFilms(page('https://other.test/manifest.json'))).toBe(false);
    });
});
