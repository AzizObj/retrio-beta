// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */

const interfaceLanguages = require('../src/common/interfaceLanguages.json');
const same = require('./languagesSame.json');
const loadSource = require('./loadSource');
const fs = require('fs');
const path = require('path');
const { FORM, NAMES, counted, english, getValues, isCounted, isUsed } = require('./interfaceStrings');

// English is what the others are measured against, and Arabic has a test of its own. A hidden language is not kept up:
// its strings may be missing until somebody offers it again, and then this measures it.
const LANGUAGES = interfaceLanguages.filter(({ hidden }) => hidden !== true).map(({ codes }) => codes[0]).filter((language) => !['en-US', 'ar-AR'].includes(language));

const read = (language) => ({
    official: require(`stremio-translations/${language}.json`),
    ours: require(`../src/common/languages/${language}.json`),
});

// Every string a language has to have: the plain ones, and each counted one in every form that the language uses.
const getWanted = (language) => [
    ...Object.keys(english).filter((key) => isUsed(key) && !NAMES.includes(key) && !isCounted(key)),
    ...counted.flatMap((key) => new Intl.PluralRules(language).resolvedOptions().pluralCategories.map((form) => `${key}_${form}`)),
];

// A form that English does not have is measured against its form for many.
const getEnglish = (key) => english[key] ?? english[`${key.replace(FORM, '')}_other`];

LANGUAGES.forEach((language) => describe(`the ${language} of the app`, () => {
    const { official, ours } = read(language);
    const strings = { ...official, ...ours };
    const wanted = getWanted(language);

    it('has every string that the app uses, in every form of a number', () => {
        expect(wanted.filter((key) => typeof strings[key] !== 'string' || strings[key].trim() === '')).toEqual([]);
    });

    // A word that the language writes like English is listed by name, so that a forgotten string still shows.
    it('leaves nothing in English', () => {
        const isWord = (key) => /[a-z]{3}/i.test(getEnglish(key));
        const left = wanted.filter((key) => strings[key] === getEnglish(key) && isWord(key) && !same[language].includes(key));
        expect(left).toEqual([]);
    });

    it('lists as the same only what is the same', () => {
        expect(same[language].filter((key) => strings[key] !== getEnglish(key))).toEqual([]);
    });

    it('keeps the values inside every string', () => {
        const rules = new Intl.PluralRules(language);
        const isOfOneNumber = (form) => Array.from({ length: 201 }, (_, number) => rules.select(number)).filter((said) => said === form).length === 1;
        const fits = (key) => {
            const values = getValues(ours[key]).join();
            if (!isCounted(key)) return values === getValues(getEnglish(key)).join();
            // English writes the number in its form for many. Only a form that is said of one number can be a word
            // without it: the Russian form for one is said of 21 too.
            const many = getValues(english[`${key.replace(FORM, '')}_other`]);
            const withoutNumber = many.filter((value) => value !== '{{count}}').join();
            return values === many.join() || isOfOneNumber(FORM.exec(key)[1]) && values === withoutNumber;
        };
        expect(Object.keys(ours).filter((key) => !fits(key))).toEqual([]);
    });

    it('only has strings that the app uses', () => {
        expect(Object.keys(ours).filter((key) => !wanted.includes(key))).toEqual([]);
    });
}));

describe('the list of languages', () => {
    it('gives every language a name and the two codes the core knows it by', () => {
        const broken = interfaceLanguages.filter(({ name, codes }) => name.trim() === '' || codes.length !== 2 || !/^[a-z]{2}-[A-Z]{2}$/.test(codes[0]) || !/^[a-z]{3}$/.test(codes[1]));
        expect(broken).toEqual([]);
    });

    it('can load every language that it names', () => {
        const loader = fs.readFileSync(path.join(__dirname, '../src/common/interfaceTranslations.ts'), 'utf8');
        const isLoaded = (language) => loader.includes(`'${language}': () => Promise.all([import('stremio-translations/${language}.json'), import('./`);
        expect(interfaceLanguages.map(({ codes }) => codes[0]).filter((language) => language !== 'en-US' && !isLoaded(language))).toEqual([]);
    });

    it('offers English and Arabic, and falls back to English from a hidden one', () => {
        const { offeredLanguages, toInterfaceLanguage } = loadSource('src/common/offeredLanguages.ts');
        expect(offeredLanguages.map(({ codes }) => codes[0])).toEqual(['en-US', 'ar-AR']);
        expect(['ara', 'ar-AR', 'eng', 'fre', 'de-DE', 'xx'].map(toInterfaceLanguage)).toEqual(['ar-AR', 'ar-AR', 'en-US', 'en-US', 'en-US', 'en-US']);
    });

    it('names no language twice', () => {
        const all = interfaceLanguages.flatMap(({ codes }) => codes);
        expect(all.filter((code, index) => all.indexOf(code) !== index)).toEqual([]);
    });
});
