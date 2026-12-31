// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');
const { default: readServerUrl } = loadSource('src/routes/Settings/Streaming/URLsManager/readServerUrl.ts');

describe('the address of a server', () => {
    it('is taken with or without its beginning', () => {
        expect(readServerUrl('http://192.168.1.5:11470')).toBe('http://192.168.1.5:11470/');
        expect(readServerUrl(' 192.168.1.5:11470 ')).toBe('http://192.168.1.5:11470/');
        expect(readServerUrl('localhost:11470')).toBe('http://localhost:11470/');
        expect(readServerUrl('https://films.example.org')).toBe('https://films.example.org/');
        expect(readServerUrl('films.example.org/server')).toBe('http://films.example.org/server');
        expect(readServerUrl('[::1]:11470')).toBe('http://[::1]:11470/');
    });

    it('is refused when it is none', () => {
        for (const text of ['', '   ', 'not an address', 'ftp://192.168.1.5', 'stremio://192.168.1.5', 'http://', 'https//localhost:11470', 'http:/localhost', 'https:localhost:11470']) {
            expect(readServerUrl(text)).toBe(null);
        }
    });
});
