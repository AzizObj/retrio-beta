// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

const { default: showsDownloads } = loadSource('src/App/showsDownloads.ts');

const plain = { _id: 'plain', hasPin: false };
const kept = { _id: 'kept', hasPin: true };
const ofAccount = { _id: 'account', hasPin: true };

describe('The films that are kept here, behind the lock', () => {
    it('are there for anyone when their owner has no PIN', () => {
        expect(showsDownloads(plain, [], true)).toBe(true);
        expect(showsDownloads(undefined, [], true)).toBe(true);
    });

    it('stay behind a PIN that this device knows, with the internet and without', () => {
        expect(showsDownloads(kept, [ofAccount], true)).toBe(false);
        expect(showsDownloads(kept, [ofAccount], false)).toBe(false);
    });

    it('open for a PIN of the account only when nobody can ask the account', () => {
        expect(showsDownloads(ofAccount, [ofAccount], true)).toBe(false);
        expect(showsDownloads(ofAccount, [ofAccount], false)).toBe(true);
    });
});
