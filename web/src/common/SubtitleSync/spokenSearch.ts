// Copyright (C) 2026 The Noir Authors

import type { SpokenLine } from './loadCues';

// A place in the video where the words were said.
export type SpokenHit = {
    start: number,
    end: number,
    text: string,
};

// Fewer letters than this are in nearly every line.
const FEWEST_LETTERS = 2;
// A sentence goes on in the next line when that line comes this soon, in seconds.
const SAME_SENTENCE = 2;

// Marks that Arabic puts on a letter, and what is left of an accent when its letter is taken apart. Russian Й and
// Ukrainian Ї are letters of their own, so their mark stays.
const MARKS = /(?<![иИ])\u0306|(?<![іІ])\u0308|[\u0300-\u0305\u0307\u0309-\u036F\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
// A mark that stays belongs to its letter: in Thai, Hindi and Japanese it is part of the word.
const NOT_A_LETTER = new RegExp('[^\\p{L}\\p{N}\\p{M}]+', 'gu');

// People type without accents, without the marks of Arabic and without minding its look-alike letters.
export const fold = (text: string): string => text
    .normalize('NFKD')
    .replace(MARKS, '')
    .replace(/\u0640/g, '')
    .replace(/[\u0671\u0622\u0623\u0625]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .toLowerCase()
    // Turkish has an I without a dot, and Greek writes its S another way at the end of a word.
    .replace(/\u0131/g, 'i')
    .replace(/\u03C2/g, '\u03C3')
    .replace(NOT_A_LETTER, ' ')
    .trim();

// Where the words were said, in the order of the video. A sentence can start in one line and end in the next.
export const findSpoken = (lines: SpokenLine[], words: string): SpokenHit[] => {
    const wanted = fold(words);
    if (wanted.replace(/ /g, '').length < FEWEST_LETTERS) return [];

    const folded = lines.map(({ text }) => fold(text));
    const hits: SpokenHit[] = [];
    lines.forEach((line, index) => {
        if (folded[index].includes(wanted)) {
            hits.push({ start: line.start, end: line.end, text: line.text });
            return;
        }

        const next = lines[index + 1];
        const goesOn = next !== undefined && next.start - line.end <= SAME_SENTENCE && !folded[index + 1].includes(wanted);
        if (wanted.includes(' ') && goesOn && `${folded[index]} ${folded[index + 1]}`.includes(wanted)) {
            hits.push({ start: line.start, end: Math.max(line.end, next.end), text: `${line.text} ${next.text}` });
        }
    });

    return hits;
};
