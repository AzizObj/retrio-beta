// Copyright (C) 2026 The Noir Authors

/* global beforeEach, describe, expect, it */

const loadSource = require('./loadSource');

describe('whose downloads they are', () => {
    const kept = new Map();
    const room = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) };
    const { OWNERS, noteOwner, tellOwners } = loadSource('src/common/Downloads/owners.ts', { '../People/room': { room } });
    beforeEach(() => kept.clear());

    it('is told to the engine once, in the order of the changes', async () => {
        const told = [];
        noteOwner({ owner: 'account', to: 'guest' });
        noteOwner({ owner: 'child', to: null });
        await tellOwners(async (...said) => told.push(said));
        await tellOwners(async (...said) => told.push(said));
        expect(told).toEqual([['give', { owner: 'account', to: 'guest' }], ['give', { owner: 'child', to: '' }]]);
        expect(kept.has(OWNERS)).toBe(false);
    });

    it('waits for an engine that does not answer yet', async () => {
        noteOwner({ owner: 'account', to: 'guest' });
        await expect(tellOwners(() => Promise.reject(new Error('no engine')))).rejects.toThrow('no engine');
        const told = [];
        await tellOwners(async (...said) => told.push(said));
        expect(told).toHaveLength(1);
    });

    it('is not forgotten when it changes while the engine is told', async () => {
        const told = [];
        const send = async (_action, { owner }) => {
            told.push(owner);
            if (owner === 'first') noteOwner({ owner: 'second', to: null });
            await null;
        };
        noteOwner({ owner: 'first', to: null });
        await Promise.all([tellOwners(send), tellOwners(send)]);
        expect(told).toEqual(['first', 'second']);
        expect(kept.has(OWNERS)).toBe(false);
    });

    it('is nobody’s when the note is damaged', async () => {
        for (const text of ['{', '{}', '[1, null, {"to":"guest"}]']) {
            kept.set(OWNERS, text);
            await tellOwners(() => Promise.reject(new Error('asked')));
        }
    });
});
