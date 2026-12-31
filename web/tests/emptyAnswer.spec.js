// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it, jest */

const loadSource = require('./loadSource');

const isEmptyAnswer = loadSource('src/common/isEmptyAnswer.ts').default;
const { isWithoutAnswer } = loadSource('src/routes/Details/Streams/useStreamsByAddon.ts', { 'stremio/common/useModelState': jest.fn(), 'stremio/common/isEmptyAnswer': { __esModule: true, default: isEmptyAnswer } });

const EMPTY = { type: 'Err', content: { type: 'EmptyContent' } };
const DOWN = { type: 'Err', content: { type: 'Env', content: { code: 1, message: 'Failed to fetch' } } };
const streams = (...contents) => contents.map((content) => ({ addon: { manifest: { id: 'org.example' } }, content }));

describe('an add-on that has nothing', () => {
    it('is known in both forms of the core', () => {
        ['EmptyContent', { type: 'EmptyContent' }].forEach((error) => expect(isEmptyAnswer(error)).toBe(true));
        ['Env', { type: 'Env' }, null, undefined, 1].forEach((error) => expect(isEmptyAnswer(error)).toBe(false));
    });

    it('did answer', () => {
        expect(isWithoutAnswer(streams(EMPTY, EMPTY))).toBe(false);
        expect(isWithoutAnswer(streams(EMPTY, DOWN))).toBe(false);
        expect(isWithoutAnswer(streams(DOWN, DOWN))).toBe(true);
        expect(isWithoutAnswer([])).toBe(false);
    });
});
