// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */
const loadSource = require('./loadSource');

const { getConfigureUrl, hideLinks, isPersonalLink, readAddonLink } = loadSource('src/common/addonUrl.ts');

describe('the link of an add-on', () => {
    it('is one on the internet, or nothing', () => {
        expect(readAddonLink(' https://a.example/manifest.json ')).toBe('https://a.example/manifest.json');
        expect(readAddonLink('stremio://a.example/x/manifest.json')).toBe('https://a.example/x/manifest.json');
        expect(readAddonLink('http://127.0.0.1:7000/manifest.json')).toBe('http://127.0.0.1:7000/manifest.json');
        ['', 'a.example', 'javascript:alert(1)', 'file:///C:/a.json', 'ms-settings:x'].forEach((text) => expect(readAddonLink(text)).toBe(null));
    });

    it('leads to its setup, whatever comes before the last part', () => {
        expect(getConfigureUrl('https://a.example/manifest.json')).toBe('https://a.example/configure');
        expect(getConfigureUrl('https://a.example/manifest.json-x/manifest.json')).toBe('https://a.example/manifest.json-x/configure');
        expect(getConfigureUrl('https://a.example/k/manifest.json?v=1')).toBe('https://a.example/k/configure?v=1');
    });

    it('is personal when it holds more than where the add-on is', () => {
        expect(isPersonalLink('https://a.example/manifest.json')).toBe(false);
        expect(isPersonalLink('https://a.example/debrid=abc/manifest.json')).toBe(true);
        expect(isPersonalLink('https://a.example/manifest.json?key=abc')).toBe(true);
        expect(isPersonalLink('https://me:abc@a.example/manifest.json')).toBe(true);
        expect(isPersonalLink('https://a.example/manifest.json#abc')).toBe(true);
        expect(isPersonalLink('x')).toBe(true);
    });

    it('keeps the keys of a link out of an error', () => {
        expect(hideLinks('GET https://a.example/debrid=abc/manifest.json?key=1 failed')).toBe('GET a.example failed');
        expect(hideLinks('No answer (https://a.example/key=1/manifest.json).')).toBe('No answer (a.example).');
        expect(hideLinks('https://a.example/x(1)secret/manifest.json')).toBe('a.example');
        expect(hideLinks('Failed to fetch')).toBe('Failed to fetch');
    });
});
