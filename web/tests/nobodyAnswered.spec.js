// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

const { isWithoutAnswer } = loadSource('src/routes/Details/Streams/useStreamsByAddon.ts', { 'stremio/common/useModelState': { __esModule: true, default: () => ({ titles: [] }) } });

const from = (id, content) => ({ addon: { transportUrl: `https://${id}.test/manifest.json`, manifest: { id, name: id } }, content });
const FAULT = { type: 'Err', content: { type: 'Env', content: 'Failed to fetch' } };
const NOTHING = { type: 'Err', content: 'EmptyContent' };
const LOCAL = from('org.stremio.local', FAULT);

describe('a film without an answer', () => {
    it('is a fault when everybody who has sources is silent', () => {
        expect(isWithoutAnswer([from('one', FAULT), from('two', FAULT), LOCAL])).toBe(true);
        expect(isWithoutAnswer([from('one', FAULT), from('two', NOTHING)])).toBe(false);
    });

    it('is none for somebody new, who has only the closed files of this device', () => {
        expect(isWithoutAnswer([LOCAL])).toBe(false);
        expect(isWithoutAnswer([])).toBe(false);
    });
});
