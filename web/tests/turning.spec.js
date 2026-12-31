// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */

const fs = require('fs');
const path = require('path');

const SOURCE = path.join(__dirname, '../src');

// These run from the left in every language: the drawings of the tape, the hours of the live guide, and one percent sign.
const NEVER_TURN = [
    'components/Moment/',
    'components/Tape/',
    'routes/Discover/Guide/',
    'routes/Downloads/Percent.less',
    'routes/Settings/Player/SubtitlesPositionSlider/',
];

// The cut-outs of a phone stay where they are, whatever the language is.
const PHYSICAL = /^\s*((margin|padding|scroll-margin|scroll-padding|border)-(left|right)\b|text-align:\s*(left|right)\b)(?!.*safe-area)/;

const listStyles = (folder) => fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    return entry.isDirectory() ? listStyles(file) : file.endsWith('.less') ? [file] : [];
});

describe('turning the page around', () => {
    it('keeps every space and text on the side where the line starts or ends', () => {
        const found = listStyles(SOURCE).flatMap((file) => {
            const name = path.relative(SOURCE, file).split(path.sep).join('/');
            if (NEVER_TURN.some((kept) => name.startsWith(kept))) return [];
            return fs.readFileSync(file, 'utf8').split('\n')
                .map((line, index) => [line, index + 1])
                .filter(([line]) => PHYSICAL.test(line))
                .map(([line, number]) => `${name}:${number} ${line.trim()}`);
        });

        expect(found).toEqual([]);
    });

    it('asks for the side of the parent by the only name Chromium knows', () => {
        const found = listStyles(SOURCE).filter((file) => /text-align:\s*match-parent/.test(fs.readFileSync(file, 'utf8')));

        expect(found).toEqual([]);
    });
});
