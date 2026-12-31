// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

const { default: toSubtitle } = loadSource('src/common/Subtitles/toSubtitle.ts');

describe('an answer of an add-on that did not come through the core', () => {
    it('keeps what the add-on says about a subtitle as texts', () => {
        const entry = { id: '12', lang: 'ara', url: 'https://a/12.srt', label: 'x', downloads: 40, ai: false, releases: ['One', 'Two'], g: { h: 1 }, fonts: ['F'], subGroup: 'g', empty: ' ', none: null };
        expect(toSubtitle(entry, 'https://a/manifest.json', 0)).toEqual({
            id: 'https://a/manifest.json_12', addonSubtitleId: '12', lang: 'ara', url: 'https://a/12.srt', label: 'x',
            marks: { downloads: '40', ai: 'false', releases: 'One | Two' },
        });
    });

    it('keeps no address, because it can have a key in it', () => {
        const entry = { id: '1', lang: 'eng', url: 'https://a/1.srt', page: 'https://a/?key=secret', pages: ['One', 'http://b'] };
        expect(JSON.stringify(toSubtitle(entry, 'a', 0).marks)).not.toMatch(/secret|http/);
    });

    it('gives one without an id its place, and is nothing without a language or an address', () => {
        expect(toSubtitle({ lang: 'eng', url: 'https://a/1' }, 'a', 3)).toMatchObject({ id: 'a_3', addonSubtitleId: '3', label: null, marks: {} });
        for (const entry of [null, undefined, 5, 'text', {}, { lang: 'eng' }, { url: 'https://a' }, { lang: 5, url: 'https://a' }]) {
            expect(toSubtitle(entry, 'a', 0)).toBeNull();
        }
    });
});
