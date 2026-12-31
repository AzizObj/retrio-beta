// Copyright (C) 2026 The Noir Authors

/* global describe, test, expect */

const loadSource = require('./loadSource');

const load = (isMobile) => loadSource('src/router/getBackFallback.ts', { 'stremio/common/Platform/device': { isMobile } }).default;
const at = (pathname, search = '') => ({ pathname, search });

describe('the way back from a page that was opened by a link', () => {
    test('leads from the film to its page', () => {
        expect(load(false)(at('/player/abc/x/y/series/tt1/tt1%3A1%3A2'))).toBe('/metadetails/series/tt1');
    });

    test('leaves the page of an episode, and doesn\'t come back to the same one', () => {
        expect(load(false)(at('/detail/series/tt1/tt1%3A1%3A2'))).toBe('/');
        expect(load(false)(at('/metadetails/series/tt1', '?season=1'))).toBe('/');
    });

    test('goes to the list of the episodes on a phone, which has a page for it', () => {
        expect(load(true)(at('/detail/series/tt1/tt1%3A1%3A2', '?season=1'))).toBe('/metadetails/series/tt1?season=1');
    });
});
