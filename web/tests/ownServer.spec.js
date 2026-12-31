// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');
const { isFromTheApp, isLeftBehind, keepOwnServer, readOwnServer } = loadSource('src/common/ownServer.ts');

const NAMED = 'streamingServerUrl=http%3A%2F%2F127.0.0.1%3A11480';

describe('the server that came with the app', () => {
    it('is named before the "#" on a TV and behind it on Windows', () => {
        expect(readOwnServer({ search: `?${NAMED}`, hash: '#/' })).toBe('http://127.0.0.1:11480/');
        expect(readOwnServer({ search: '', hash: `#/player/a%2Fb?x=1&${NAMED}` })).toBe('http://127.0.0.1:11480/');
    });

    it('is the one that the app wrote behind a link from outside', () => {
        expect(readOwnServer({ search: '', hash: `#/?streamingServerUrl=http%3A%2F%2F127.0.0.1%3A55000&${NAMED}` })).toBe('http://127.0.0.1:11480/');
    });

    it('is only one on this device', () => {
        for (const address of ['', 'x', 'http://192.168.0.10:11470', 'https://127.0.0.1:11480', 'http://127.0.0.1.example.org']) {
            expect(readOwnServer({ search: `?streamingServerUrl=${encodeURIComponent(address)}`, hash: '#/' })).toBe(null);
        }
        expect(readOwnServer({ search: '', hash: '' })).toBe(null);
    });

    it('is still known when the page is loaded again for another person', () => {
        const kept = new Map();
        const storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
        const other = `#/?${NAMED.replace('11480', '60000')}`;
        expect(keepOwnServer({ search: '', hash: '#/' }, false, storage)).toBe(null);
        expect(keepOwnServer({ search: '', hash: `#/?${NAMED}` }, false, storage)).toBe('http://127.0.0.1:11480/');
        expect(keepOwnServer({ search: '', hash: '#/library' }, true, storage)).toBe('http://127.0.0.1:11480/');
        // A link from outside wrote there, and the page was loaded again.
        expect(keepOwnServer({ search: '', hash: other }, true, storage)).toBe('http://127.0.0.1:11480/');
        // The app opened the page at another place.
        expect(keepOwnServer({ search: '', hash: other }, false, storage)).toBe('http://127.0.0.1:60000/');
        expect(keepOwnServer({ search: `?${NAMED}`, hash: '#/' }, true, storage)).toBe('http://127.0.0.1:11480/');
    });

    it('leaves places behind where nobody listens any more, and only those', () => {
        const named = 'http://127.0.0.1:60000/';
        expect(isLeftBehind('http://127.0.0.1:60569/', named)).toBe(true);
        for (const url of [named, 'http://127.0.0.1:11470/', 'http://127.0.0.1:8080/', 'http://192.168.1.5:60569/', 'https://127.0.0.1:60569/', 'x']) {
            expect(isLeftBehind(url, named)).toBe(false);
        }
    });

    it('leads only those back whom the app itself led away', () => {
        const named = 'http://127.0.0.1:60000/';
        expect(isFromTheApp('http://127.0.0.1:11470/', named)).toBe(true);
        expect(isFromTheApp('http://127.0.0.1:60569/', named)).toBe(true);
        for (const url of ['http://localhost:8090/', 'http://127.0.0.1:8090/', 'http://192.168.1.5:11470/', 'https://films.example.org/']) {
            expect(isFromTheApp(url, named)).toBe(false);
        }
    });
});
