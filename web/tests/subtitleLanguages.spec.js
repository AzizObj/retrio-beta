// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */

const loadSource = require('./loadSource');

const { SUBTITLE_LANGUAGES, hasSubtitleLanguage, toSubtitleLanguage } = loadSource('src/common/subtitleLanguages.ts', {
    './CONSTANTS': { LOCAL_SUBTITLES_LANGUAGE: 'local' },
});

describe('the languages of the subtitles', () => {
    const shows = (lang) => hasSubtitleLanguage({ lang });

    it('are English and Arabic, however an add-on writes them', () => {
        expect(SUBTITLE_LANGUAGES).toEqual(['eng', 'ara']);
        ['eng', 'en', 'en-US', 'English', 'English [SDH]', '[English]', '1. English', 'ara', 'ar', 'ar-SA', 'Arabic', 'العربية'].forEach((lang) => expect([lang, shows(lang)]).toEqual([lang, true]));
    });

    it('hide every other one', () => {
        ['fre', 'fr', 'French', 'spa', 'pt-BR', 'pob', 'Türkçe', 'per', 'heb', 'jpn'].forEach((lang) => expect([lang, shows(lang)]).toEqual([lang, false]));
    });

    it('keep a file of the person, and a track that does not say its language', () => {
        ['local', 'Track 1', 'track12', 'und', 'Unknown'].forEach((lang) => expect([lang, shows(lang)]).toEqual([lang, true]));
    });

    it('take no other language from a profile that has one', () => {
        expect(toSubtitleLanguage('eng')).toBe('eng');
        expect(toSubtitleLanguage('ar')).toBe('ara');
        expect(toSubtitleLanguage('fre')).toBe(null);
        expect(toSubtitleLanguage(null)).toBe(null);
    });
});
