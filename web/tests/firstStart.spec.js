// Copyright (C) 2026 The Noir Authors

/* global beforeEach, describe, expect, it, jest */

const loadSource = require('./loadSource');

const storage = new Map();
global.localStorage = {
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => { storage.set(key, value); },
};

// As if the app was opened anew.
const open = () => loadSource('src/common/FirstStart/firstStart.ts', {});
const { readCopiedLink } = loadSource('src/common/FirstStart/copiedLink.ts');

const addons = (...own) => [{ flags: { official: true } }, ...own.map(() => ({ flags: { official: false } }))];
const NEW = { auth: null, addons: addons() };

let app;
beforeEach(() => {
    storage.clear();
    app = open();
});

describe('the first start', () => {
    it('asks somebody new until they answer, and never again', () => {
        expect(app.isFirstStart(NEW)).toBe(true);
        expect(open().isFirstStart(NEW)).toBe(true);
        app.finishFirstStart();
        expect(app.isFirstStart(NEW)).toBe(false);
        expect(open().isFirstStart(NEW)).toBe(false);
    });

    it('lets go of whoever has answered, also without room on the disk', () => {
        const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        const set = jest.spyOn(global.localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
        app.finishFirstStart();
        expect(app.isFirstStart(NEW)).toBe(false);
        set.mockRestore();
        error.mockRestore();
    });

    it('leaves everybody alone who has an account or an add-on, also after they sign out', () => {
        [{ ...NEW, auth: {} }, { ...NEW, addons: addons('one') }].forEach((profile) => {
            storage.clear();
            expect(open().isFirstStart(profile)).toBe(false);
            expect(open().isFirstStart(NEW)).toBe(false);
        });
    });

    it('chooses the languages once, and the question still comes', () => {
        expect(app.areLanguagesSet()).toBe(false);
        app.keepLanguages();
        expect(open().areLanguagesSet()).toBe(true);
        expect(app.isFirstStart(NEW)).toBe(true);
        app.finishFirstStart();
        app.keepLanguages();
        expect(app.isFirstStart(NEW)).toBe(false);
    });

    it('takes the languages of Windows, and Arabic subtitles for whoever has Arabic at all', () => {
        const { getLanguages } = app;
        expect(getLanguages(['ar-SA', 'en-US'])).toEqual({ interfaceLanguage: 'ar-AR', subtitlesLanguage: 'ara' });
        expect(getLanguages(['en-US', 'ar'])).toEqual({ interfaceLanguage: 'en-US', subtitlesLanguage: 'ara' });
        expect(getLanguages(['fr-FR', 'arn'])).toEqual({ interfaceLanguage: 'en-US', subtitlesLanguage: 'eng' });
        expect(getLanguages([])).toEqual({ interfaceLanguage: 'en-US', subtitlesLanguage: 'eng' });
    });
});

describe('the link that was copied', () => {
    it('is taken only when it is one of an add-on', () => {
        expect(readCopiedLink(' https://example.com/abc/manifest.json\n')).toBe('https://example.com/abc/manifest.json');
        expect(readCopiedLink('stremio://example.com/manifest.json?x=1')).toBe('https://example.com/manifest.json?x=1');
        ['', 'manifest.json', 'https://example.com/', 'https://example.com/?a=/manifest.json', 'file:///C:/manifest.json', 'my password',
            'https://one.example/manifest.json\nhttps://two.example/key/manifest.json', 'https://one.example/a b/manifest.json'].forEach((text) => {
            expect(readCopiedLink(text)).toBe(null);
        });
    });
});
