// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */

const { english, isUsed, own } = require('./interfaceStrings');

// The app has a name of its own. The other one is said only where somebody brings a library from there, or is still signed in there.
const SAYS_IT = [
    'ADDON_CANTDETECT', 'LEAVE_ACCOUNT_DESC', 'START_MOVE', 'SIGN_IN_OLD', 'SIGN_IN_EMAIL_TEXT', 'SIGN_IN_CREATE_ONE', 'SIGN_IN_CREATE', 'TRAKT_OLD', 'SETTINGS_ACCOUNT_DELETION_DESC', 'SETTINGS_ACCOUNT_DELETION_SUPPORTERS_DESC',
    'SETTINGS_PLAN_FREE_DESC', 'SETTINGS_IMPORT_ACCOUNT_DESC', 'WEBSITE_DATA_EXPORT_DESCRIPTION',
];
const mayUse = (key) => SAYS_IT.includes(key) || key === 'MOVE' || key.startsWith('MOVE_');

const LANGUAGES = {
    'en-US': english,
    'ar-AR': Object.assign({}, require('stremio-translations/ar-AR.json'), require('../src/common/arabic.json'), ...own.map((translations) => translations['ar-AR'])),
};

describe('the name of the app', () => {
    Object.entries(LANGUAGES).forEach(([language, strings]) => it(`is never another one in ${language}`, () => {
        const wrong = Object.keys(strings).filter((key) => isUsed(key) && !mayUse(key) && /stremio|ستريميو|ستريمو/i.test(strings[key]));
        expect(wrong.map((key) => `${key}: ${strings[key]}`)).toEqual([]);
    }));
});
