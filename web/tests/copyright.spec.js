// Copyright (C) 2017-2026 Smart code 203358507

/* global describe, expect, test */

const fs = require('fs');
const { readdirpPromise } = require('readdirp');

// The files of the official app keep its header, and the ones of this build have their own.
const COPYRIGHT_HEADER = /^\/\/ Copyright \(C\) (?:2017-\d{4} Smart code 203358507|\d{4} The Noir Authors)/;

describe('copyright', () => {
    test.each(['.js', '.less'])('every %s file has a header', async (extension) => {
        const files = await readdirpPromise('src', { fileFilter: ({ basename }) => basename.endsWith(extension) });
        expect(files.length).toBeGreaterThan(50);
        const without = files.filter(({ fullPath }) => !COPYRIGHT_HEADER.test(fs.readFileSync(fullPath, 'utf8')));
        expect(without.map(({ path }) => path)).toEqual([]);
    });
});
