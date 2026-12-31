// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

const { default: getPlainError } = loadSource('src/common/plainError.ts');
const { default: messages } = loadSource('src/common/messageTranslations.ts');

describe('an error of the core', () => {
    it('is told in words that the app has in both languages', () => {
        const all = [['Env', 1], ['Env', 2], ['Env', 3], ['Env', 8], ['Other', 3], ['Other', 5], ['Other', 6]];
        for (const [type, code] of all) {
            const key = getPlainError({ type, code });
            expect(messages['en-US'][key]).toBeTruthy();
            expect(messages['ar-AR'][key]).toBeTruthy();
        }
    });

    it('says nothing of its own when nobody would understand it', () => {
        expect(getPlainError({ type: 'Env', code: 1001, message: 'https://addon.example/key/manifest.json' })).toBe(null);
        expect(getPlainError({})).toBe(null);
    });
});
