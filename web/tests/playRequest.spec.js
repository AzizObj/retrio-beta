// Copyright (C) 2026 The Noir Authors

/* global describe, test, expect */

const loadSource = require('./loadSource');
const { getPlayRequestDecision } = loadSource('src/routes/Details/playRequest.ts');

describe('play request decision', () => {
    test('waits for an action while sources load, then plays a resume action', () => {
        expect(getPlayRequestDecision(true, 'video', null, true)).toBe('waiting');
        expect(getPlayRequestDecision(true, 'video', { href: '/player' }, false)).toBe('ready');
    });

    test('waits while a saved link decodes or the loaded stream id differs', () => {
        expect(getPlayRequestDecision(true, 'video', { disabled: true }, false, 'video')).toBe('waiting');
        expect(getPlayRequestDecision(true, 'video', null, false, null)).toBe('waiting');
    });

    test('ignores absent requests and only accepts internal player routes', () => {
        expect(getPlayRequestDecision(false, 'video', { href: '/player' }, false)).toBe('ignore');
        expect(getPlayRequestDecision(true, 'video', { href: 'https://example.com/player' }, false)).toBe('give-up');
        expect(getPlayRequestDecision(true, 'video', { href: 'stremio://player' }, false)).toBe('give-up');
        expect(getPlayRequestDecision(true, 'video', { href: '#/player' }, false)).toBe('ready');
    });

    test('gives up when there is no resumable playback', () => {
        expect(getPlayRequestDecision(true, 'video', null, false)).toBe('give-up');
        expect(getPlayRequestDecision(true, 'video', { href: '/external', target: '_blank' }, false)).toBe('give-up');
        // Without a saved place, the best source plays.
        expect(getPlayRequestDecision(true, 'video', { href: '/player' }, false)).toBe('ready');
    });
});
