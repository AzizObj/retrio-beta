// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */

const loadSource = require('./loadSource');
const textWeight = require('../tools/postcss/textWeight');

const { DEFAULTS, LAYOUTS, OPTIONS, cleanOptions, isLayout } = loadSource('src/common/CustomInterface/options.ts');
const { default: translations } = loadSource('src/common/CustomInterface/translations.ts');

describe('the looks of the app', () => {
    it('has two layouts, and does not know the one that was taken away', () => {
        expect(LAYOUTS).toEqual(['cinema', 'dock']);
        expect(isLayout('library')).toBe(false);
    });

    it('gives a choice that is gone the closest one that is left', () => {
        expect(cleanOptions({ posters: 'huge', weight: 'medium', motion: 'calm' })).toEqual({ posters: 'large', weight: 'bold', motion: 'off' });
        expect(cleanOptions({ weight: 'heavy', corners: 'round' })).toEqual({});
    });

    it('starts with the weight of the design', () => {
        LAYOUTS.forEach((layout) => expect(DEFAULTS[layout].weight).toBe('regular'));
    });

    it('has a name for every choice of the weight, in both languages', () => {
        ['en-US', 'ar-AR'].forEach((language) => {
            expect(translations[language]).toHaveProperty('UI_WEIGHT');
            OPTIONS.weight.forEach((choice) => expect(translations[language]).toHaveProperty(`UI_WEIGHT_${choice.toUpperCase()}`));
        });
    });
});

describe('the weight of the text', () => {
    // What the step makes of one line of a rule.
    const build = (prop, value, parent = { type: 'rule' }) => {
        const declaration = { prop, value, parent };
        textWeight().Declaration[prop](declaration);
        return declaration.value;
    };
    const shifted = (weight) => `calc(${weight} + var(--text-weight-shift, 0))`;

    it('moves every weight by the same step', () => {
        expect(build('font-weight', '600')).toBe(shifted(600));
        expect(build('font-weight', 'bold')).toBe(shifted(700));
    });

    it('finds the weight inside a font, and gives one to a font without it', () => {
        expect(build('font', '500 1.2rem/1.1 Noir, serif')).toBe(`${shifted(500)} 1.2rem/1.1 Noir, serif`);
        expect(build('font', 'italic 700 2rem Noir')).toBe(`italic ${shifted(700)} 2rem Noir`);
        expect(build('font', '1rem Noir')).toBe(`${shifted(400)} 1rem Noir`);
    });

    it('leaves alone what is not a weight of its own', () => {
        expect(build('font-weight', 'inherit')).toBe('inherit');
        expect(build('font', 'inherit')).toBe('inherit');
        expect(build('font-weight', '400', { type: 'atrule', name: 'font-face' })).toBe('400');
    });

    it('changes nothing the second time', () => {
        [['font-weight', '600'], ['font', '500 1rem Noir']].forEach(([prop, value]) => {
            const once = build(prop, value);
            expect(build(prop, once)).toBe(once);
        });
    });
});
