// Copyright (C) 2026 The Noir Authors

// What the tests of the languages know about the strings of the app.
const fs = require('fs');
const path = require('path');
const officialEnglish = require('stremio-translations/en-US.json');
const loadSource = require('./loadSource');

const SOURCE = path.join(__dirname, '../src');
// The files that hold translations: a name in them does not mean that the app asks for it.
const TRANSLATED = /translations\.ts$|arabic\.json$|languages[\\/][^\\/]+\.json$/i;
const FORM = /_(zero|one|two|few|many|other)$/;

const getFiles = (folder) => fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    return entry.isDirectory() ? getFiles(file) : [file];
});

const files = getFiles(SOURCE);
const own = files.filter((file) => /translations\.ts$/i.test(file) && !file.endsWith('interfaceTranslations.ts'))
    .map((file) => loadSource(path.relative(path.join(__dirname, '..'), file)).default);

const english = Object.assign({}, officialEnglish, ...own.map((translations) => translations['en-US']));

// The names of the strings that the app asks for. Some are put together from a fixed start and a value.
const code = files.filter((file) => /\.(js|ts|tsx|json)$/.test(file) && !TRANSLATED.test(file))
    .map((file) => fs.readFileSync(file, 'utf8')).join('\n');
const words = new Set(code.match(/\w+/g));
const starts = [...new Set(code.match(/(?<=[`'])[A-Z]+(?:_[A-Z]+)*_(?=\$\{|')/g))];
const withoutForm = (key) => key.replace(/_(zero|one|two|few|many|other|short)$/, '');
const isUsed = (key) => words.has(withoutForm(key)) || starts.some((start) => key.startsWith(start));

// Names and keys of the keyboard are the same in every language.
const NAMES = [
    'ADDON_VERSION_SHORT', 'SETTINGS_SHORTCUT_SHIFT', 'SETTINGS_SHORTCUT_ESC', 'SETTINGS_SHORTCUT_CTRL', 'SETTINGS_SHORTCUT_BACKSPACE', 'SETTINGS_SHORTCUT_SPACE', 'SETTINGS_SHORTCUT_TO',
    'SETTINGS_IMPORT_ACCOUNT_APPLE', 'USER_PROFILES_LABEL', 'WEBSITE_FACEBOOK', 'THEME_GROUP_SUPPORTERS', 'THEME_NAME_DEFAULT', 'THEME_NAME_RETRIO', 'THEME_NAME_NOIR', 'UI_FONT_JAKARTA',
];

// A counted string is one that English writes twice: for one, and for more.
const counted = Object.keys(english).filter((key) => key.endsWith('_other') && `${withoutForm(key)}_one` in english && isUsed(key)).map(withoutForm);
const isCounted = (key) => FORM.test(key) && counted.includes(key.replace(FORM, ''));

const getValues = (text) => (text.match(/\{\{\w+\}\}|%s/g) ?? []).sort();

module.exports = { FORM, NAMES, counted, english, files, getValues, isCounted, isUsed, own, withoutForm };
