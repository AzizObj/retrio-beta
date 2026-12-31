// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it, jest, afterEach */

const loadSource = require('./loadSource');
const { forgetBroken, isBroken, markBroken } = loadSource('src/routes/Details/Streams/brokenSources.ts');

const HOUR = 60 * 60 * 1000;
const link = (url, more) => ({ url, name: 'addon', ...more });

afterEach(() => jest.restoreAllMocks());

describe('the sources that stopped', () => {
    it('knows one again by its link, and nobody else', () => {
        markBroken(link('https://a/1'));
        expect(isBroken(link('https://a/1'))).toBe(true);
        expect(isBroken(link('https://a/2'))).toBe(false);
    });

    it('knows the same file of the same add-on when it has a new link', () => {
        const file = { behaviorHints: { filename: 'film.mkv' } };
        markBroken(link('https://b/old', file));
        expect(isBroken(link('https://b/new', file))).toBe(true);
        // Another service can still have the same file.
        expect(isBroken({ ...link('https://c/new', file), name: 'other addon' })).toBe(false);
    });

    it('never takes two sources without a link and a file for the same', () => {
        markBroken({ name: 'website', externalUrl: 'https://site' });
        expect(isBroken({ name: 'website', externalUrl: 'https://other' })).toBe(false);
    });

    it('gives a source another chance after an hour, or as soon as it plays', () => {
        const source = link('https://d/1');
        markBroken(source);
        forgetBroken(source);
        expect(isBroken(source)).toBe(false);
        markBroken(source);
        const now = Date.now();
        jest.spyOn(Date, 'now').mockReturnValue(now + HOUR + 1);
        expect(isBroken(source)).toBe(false);
    });
});
