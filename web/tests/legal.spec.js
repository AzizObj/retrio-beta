// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

const { getLegalText, isLegalId, UPDATED } = loadSource('src/common/Legal/index.ts');
const IDS = ['privacy', 'terms'];

describe('the pages about privacy and the terms', () => {
    it.each(IDS)('say the same in both languages: %s', (id) => {
        const english = getLegalText(id, 'en-US');
        const arabic = getLegalText(id, 'ar-AR');
        expect(arabic.parts.map(({ text }) => text.length)).toEqual(english.parts.map(({ text }) => text.length));
        for (const { title, text } of [{ title: arabic.title, text: [arabic.short] }, ...arabic.parts]) {
            for (const line of [title, ...text]) {
                expect(line).toMatch(/[\u0600-\u06FF]/);
                expect(line).not.toMatch(/[\u0660-\u0669]/);
            }
        }
    });

    it.each(IDS)('name the same services in both languages: %s', (id) => {
        const names = (language) => {
            const { parts } = getLegalText(id, language);
            return ['TMDB', 'Trakt', 'MDBList', 'Discord', 'YouTube', 'Internet Archive', '400']
                .filter((name) => parts.some(({ text }) => text.some((line) => line.includes(name))));
        };
        expect(names('ar-AR')).toEqual(names('en-US'));
    });

    it('fall back to English, and know their names only', () => {
        expect(getLegalText('terms', 'fr-FR')).toBe(getLegalText('terms', 'en-US'));
        expect(isLegalId('privacy')).toBe(true);
        for (const other of [undefined, '', 'constructor', 'help']) expect(isLegalId(other)).toBe(false);
    });

    it('have a real date', () => {
        expect(new Date(UPDATED).toISOString().slice(0, 10)).toBe(UPDATED);
    });
});
