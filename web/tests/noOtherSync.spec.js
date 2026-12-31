// Copyright (C) 2026 The Noir Authors

const fs = require('fs');
const path = require('path');

const read = (folder) => fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    return entry.isDirectory() ? read(file) : /\.(js|jsx|ts|tsx)$/.test(entry.name) ? [[file, fs.readFileSync(file, 'utf8')]] : [];
});

// Two syncs that move the same subtitle show two numbers for it. Ours is the only one.
describe('the subtitle sync of Stremio', () => {
    it.each(['src', 'node_modules/@stremio/stremio-video/src'])('is not in %s any more', (folder) => {
        const left = read(path.join(__dirname, '..', folder))
            .filter(([, text]) => /SupporterSubtitles|supporterSubtitles|subGroupOffset|[sS]ubtitleSignature/.test(text));
        expect(left.map(([file]) => file)).toEqual([]);
    });
});
