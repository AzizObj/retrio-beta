// Copyright (C) 2026 The Noir Authors

/* global describe, test, expect */

const loadSource = require('./loadSource');
const { findSameRelease } = loadSource('src/routes/Details/Streams/sameRelease.ts');

describe('findSameRelease', () => {
    test('matches filename before lower priority rules', () => {
        const saved = { name: 'x', description: 'y', behaviorHints: { filename: 'episode.mkv' }, infoHash: 'hash', fileIdx: 1 };
        const lower = { name: 'x', description: 'y', infoHash: 'hash', fileIdx: 1 };
        const filename = { name: 'other', description: 'other', behaviorHints: { filename: 'episode.mkv' } };
        expect(findSameRelease(saved, [lower, filename])).toBe(filename);
    });

    test('matches info hash and file index', () => {
        const saved = { name: 'saved', description: 'saved', infoHash: 'hash', fileIdx: 2 };
        const candidate = { name: 'fresh', description: 'fresh', infoHash: 'hash', fileIdx: 2 };
        expect(findSameRelease(saved, [candidate])).toBe(candidate);
    });

    test('prefers info hash over binge group and binge group over name and description', () => {
        const saved = { name: 'name', description: 'desc', infoHash: 'hash', fileIdx: 1, behaviorHints: { bingeGroup: 'group' } };
        const descriptive = { name: 'name', description: 'desc' };
        const binge = { name: 'binge', description: 'binge', behaviorHints: { bingeGroup: 'group' } };
        const torrent = { name: 'torrent', description: 'torrent', infoHash: 'hash', fileIdx: 1 };
        expect(findSameRelease(saved, [descriptive, binge, torrent])).toBe(torrent);
        expect(findSameRelease(saved, [descriptive, binge])).toBe(binge);
    });

    test('matches binge group', () => {
        const saved = { name: 'saved', description: 'saved', behaviorHints: { bingeGroup: 'group' } };
        const candidate = { name: 'fresh', description: 'fresh', behaviorHints: { bingeGroup: 'group' } };
        expect(findSameRelease(saved, [candidate])).toBe(candidate);
    });

    test('takes the source with the same words when a whole group fits', () => {
        const behaviorHints = { bingeGroup: 'group' };
        const saved = { name: 'name', description: 'desc', behaviorHints };
        const other = { name: 'name', description: 'other', behaviorHints };
        const same = { name: 'name', description: 'desc', behaviorHints };
        expect(findSameRelease(saved, [other, same])).toBe(same);
        expect(findSameRelease(saved, [other])).toBe(other);
    });

    test('matches name and description or title', () => {
        const saved = { name: 'name', description: 'desc' };
        const description = { name: 'name', description: 'desc' };
        const title = { name: 'name', title: 'desc' };
        expect(findSameRelease(saved, [description])).toBe(description);
        expect(findSameRelease(saved, [title])).toBe(title);
    });

    test('does not match different releases or matching URLs', () => {
        const saved = { name: 'saved', description: 'saved', url: 'https://same' };
        expect(findSameRelease(saved, [{ name: 'other', description: 'other', url: 'https://same' }])).toBeNull();
    });
});
