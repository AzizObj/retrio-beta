// Copyright (C) 2026 The Noir Authors

const loadSource = require('./loadSource');

const load = (profile) => loadSource('src/common/storedLanguage.ts', {
    './People/room': { room: { getItem: (key) => {
        if (key !== 'profile') throw new Error(key);
        if (profile instanceof Error) throw profile;
        return profile;
    } } },
}).getStoredLanguage();

const speaking = (interfaceLanguage) => JSON.stringify({ settings: { interfaceLanguage } });

describe('the language before the core is there', () => {
    it('is the one of the last time', () => {
        expect(load(speaking('ara'))).toBe('ar-AR');
        expect(load(speaking('eng'))).toBe('en-US');
    });

    it('is English when nothing is kept, or nothing that can be read', () => {
        for (const profile of [null, '', '{', 'null', '{}', '{"settings":{}}', speaking('xx'), speaking(4), new Error('no storage')]) expect(load(profile)).toBe('en-US');
    });
});
