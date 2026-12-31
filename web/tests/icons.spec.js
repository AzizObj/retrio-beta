// Copyright (C) 2026 The Noir Authors

const fs = require('fs');
const path = require('path');
const icons = require('../src/components/Icon/icons.json');
const retrio = require('../src/components/Icon/retrio.json');

const { kept } = icons;
const drawn = { ...icons.drawn, ...retrio };

const root = path.join(__dirname, '..');
const official = fs.readFileSync(path.join(root, 'node_modules/@stremio/stremio-icons/react/dist/index.js'), 'utf8');
const officialNames = Array.from(official.matchAll(/["']?([a-z0-9-]+)["']?: \{ viewBox/g), ([, name]) => name);

const readSources = (directory) => fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return readSources(file);
    return /\.(js|tsx?)$/.test(entry.name) ? [fs.readFileSync(file, 'utf8')] : [];
});

// Words of the code that are also names of symbols, and are not used as one. 'anime' is a kind of title at Nuvio.
const ONLY_WORDS = ['anime'];

describe('icons', () => {
    const source = readSources(path.join(root, 'src')).join('\n');

    // An official update can start to use a symbol that we have not drawn. It would show nothing.
    test('every official symbol in the code has one of ours', () => {
        expect(officialNames.length).toBeGreaterThan(100);
        const missing = officialNames.filter((name) => new RegExp(`['"\`]${name}['"\`]`).test(source) && !(name in drawn) && !(name in kept) && !ONLY_WORDS.includes(name));
        expect(missing).toEqual([]);
    });

    test('every symbol named in the code exists', () => {
        const names = Array.from(source.matchAll(/<Icon\b[^>]*?\bname=\{?['"]([\w-]+)['"]/g), ([, name]) => name);
        expect(names.filter((name) => !(name in drawn) && !(name in kept))).toEqual([]);
    });
});
