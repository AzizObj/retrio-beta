// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const fs = require('fs');
const officialArabic = require('stremio-translations/ar-AR.json');
const ourArabic = require('../src/common/arabic.json');
const loadSource = require('./loadSource');
const { NAMES, english, files, getValues, isUsed, own, withoutForm } = require('./interfaceStrings');

const arabic = Object.assign({}, officialArabic, ourArabic, ...own.map((translations) => translations['ar-AR']));

const { asName, formatDate, formatEpisode, formatEpisodeLine, formatRuntime, formatShortTimeLeft, formatTimeLeft, formatYears, toPlainDigits, withPlainDigits } = loadSource('src/common/format.ts');
// Like i18next: a count picks the form of the word that the language uses for it.
const translate = (strings, language = 'en') => (key, values = {}) => {
    const form = typeof values.count === 'number' ? `${key}_${new Intl.PluralRules(language).select(values.count)}` : null;
    const text = form !== null && form in strings ? strings[form] : strings[key];
    return text.replace(/\{\{(\w+)\}\}/g, (_text, name) => values[name]);
};

describe('the Arabic of the app', () => {
    it('reads the numbers of an Arabic and a Persian keyboard', () => {
        expect(toPlainDigits('١٢٣٤٥٦٧٨٩٠')).toBe('1234567890');
        expect(toPlainDigits('۰۱۹')).toBe('019');
        expect(toPlainDigits('12 ab')).toBe('12 ab');
    });

    it('has every string that the app uses', () => {
        const left = Object.keys(english).filter((key) => isUsed(key) && !NAMES.includes(key) && !/[\u0600-\u06FF]/.test(arabic[key] ?? ''));
        expect(left).toEqual([]);
    });

    // The same words for everybody who reads Arabic.
    it('has no words of one dialect', () => {
        const dialect = /(?<![\u0600-\u06FF])(?:بس|مو|مب|الحين|وش|ليه|ليش|كذا|زين|أبي|تبي|يبي|اللي|هذي|عشان|لين|تطلع|يطلع|ما رد|ما يعرف|ما فيه|خذ|شوف|نازل)(?![\u0600-\u06FF])/;
        const ours = Object.assign({}, ourArabic, ...own.map((translations) => translations['ar-AR']));
        expect(Object.entries(ours).filter(([, text]) => dialect.test(text))).toEqual([]);
    });

    // The app cuts off what is lower than its line, so a mark under a letter that goes below the line is half gone.
    it('has no mark that the line cuts off', () => {
        const low = /[جحخرزسشصضعغقلمنوىي][\u064D\u0650](?![\u0621-\u064A])/;
        expect(Object.entries(arabic).filter(([key, text]) => isUsed(key) && low.test(text))).toEqual([]);
    });

    it('only has strings that exist', () => {
        const exists = (key) => key in english || `${withoutForm(key)}_other` in english;
        expect(Object.keys(ourArabic).filter((key) => !exists(key))).toEqual([]);
    });

    it('keeps the values inside every string', () => {
        // "One addon" and "two addons" are words in Arabic, so they do not need the number.
        const changed = Object.keys(ourArabic).filter((key) => key in english && !/_(zero|one|two)$/.test(key))
            .filter((key) => getValues(ourArabic[key]).join() !== getValues(english[key]).join());
        expect(changed).toEqual([]);
    });

    it('is asked for by the component, so the words change together with the language', () => {
        const fixed = files.filter((file) => /\{[^}]*\bt\b[^}]*\}\s*(=\s*require\(|from )'i18next'/.test(fs.readFileSync(file, 'utf8')));
        expect(fixed).toEqual([]);
    });

    it('has room for its letters, because heights are counted in lines', () => {
        const fixed = files.filter((file) => file.endsWith('.less') && /max-height: *[0-9.]+em;/.test(fs.readFileSync(file, 'utf8')));
        expect(fixed).toEqual([]);
    });

    it('writes the episodes and the lengths', () => {
        const episode = { season: 1, episode: 4 };
        expect(formatEpisode(episode, translate(arabic))).toBe('الموسم 1 · الحلقة 4');
        expect(formatEpisode(episode, translate(english))).toBe('S1 E4');
        expect(formatEpisode({}, translate(arabic))).toBe(null);
        expect(['55 min', '1h 42min', '24'].map((length) => formatRuntime(length, translate(arabic, 'ar')))).toEqual(['55 دقيقة', 'ساعة 42 دقيقة', '24']);
        expect(['1 min', '2 min', '5 min', '2h', '3h'].map((length) => formatRuntime(length, translate(arabic, 'ar')))).toEqual(['دقيقة واحدة', 'دقيقتان', '5 دقائق', 'ساعتان', '3 ساعات']);
        expect(['55 min', '1h 42min'].map((length) => formatRuntime(length, translate(english)))).toEqual(['55 min', '1 h 42 min']);
        // Minutes alone are told in hours too.
        expect(['142 min', '120 min', '60 minutes', '48 min', '0 min'].map((length) => formatRuntime(length, translate(english)))).toEqual(['2 h 22 min', '2 h', '1 h', '48 min', '0 min']);
        expect(formatRuntime('142 min', translate(arabic, 'ar'))).toBe('ساعتان 22 دقيقة');
        expect(formatRuntime(null, translate(arabic, 'ar'))).toBe(null);
        expect([29, 60, 80, 142].map((minutes) => formatTimeLeft(minutes, translate(english)))).toEqual(['29 min left', '1 h left', '1 h 20 min left', '2 h 22 min left']);
        expect([29, 120, 142].map((minutes) => formatShortTimeLeft(minutes, translate(english)))).toEqual(['29m left', '2h left', '2h 22m left']);
        expect([29, 120, 142].map((minutes) => formatShortTimeLeft(minutes, translate(arabic, 'ar')))).toEqual(['باقي 29 د', 'باقي 2 س', 'باقي 2 س 22 د']);
        expect([29, 60, 125].map((minutes) => formatTimeLeft(minutes, translate(arabic, 'ar')))).toEqual(['بقيت 29 دقيقة', 'بقيت ساعة', 'بقيت ساعتان 5 دقائق']);
    });

    it('writes a name with no number as it is, so a film never says its name twice', () => {
        const episode = { season: 1, episode: 4 };
        expect(formatEpisodeLine({ title: 'Cars' }, translate(arabic))).toBe('Cars');
        expect(formatEpisodeLine({}, translate(arabic))).toBe('');
        expect(formatEpisodeLine(episode, translate(english))).toBe('S1 E4');
        expect(formatEpisodeLine({ ...episode, title: 'Pilot' }, translate(english))).toBe(`S1 E4 · ${asName('Pilot')}`);
    });

    it('writes numbers with the digits 0 to 9 only', () => {
        expect(Object.entries(arabic).filter(([, text]) => /[\u0660-\u0669\u06F0-\u06F9]/.test(text))).toEqual([]);
        // The Arabic of Saudi Arabia would write other digits, and another year.
        ['ar', 'ar-AR', 'ar-SA', 'ar-EG'].forEach((language) => {
            expect(formatDate('2026-12-26T12:00:00Z', language)).toMatch(/^26 .*2026$/);
            expect(new Intl.NumberFormat(withPlainDigits(language)).format(12)).toBe('12');
        });
        const fixed = files.filter((file) => /toLocale(?:Date|Time)?String\((?:\[\]|i18n)|Intl\.(?:DateTime|Number|RelativeTime)Format\(i18n/.test(fs.readFileSync(file, 'utf8')));
        expect(fixed).toEqual([]);
    });

    it('writes the years of a show so that they read from the right, like the words around them', () => {
        // A plain hyphen would join the two into one number, and the last year would come first.
        expect(formatYears('2008-2013')).toBe('2008–2013');
        expect(formatYears('2008–2013')).toBe('2008–2013');
        expect(formatYears('2019 - ')).toBe('2019–');
        expect(formatYears('1994')).toBe('1994');
        expect(formatYears(null, '1990-09-12T12:00:00.000Z')).toBe('1990');
        expect(formatYears(null, null)).toBe(null);
    });

    it('has all the forms of a number', () => {
        const counted = Object.keys(english).filter((key) => key.endsWith('_other') && `${withoutForm(key)}_one` in english && isUsed(key));
        const missing = counted.flatMap((key) => ['zero', 'one', 'two', 'few', 'many', 'other'].map((form) => `${withoutForm(key)}_${form}`)).filter((key) => !(key in arabic));
        expect(missing).toEqual([]);
    });
});
