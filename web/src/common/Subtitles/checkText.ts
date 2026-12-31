// Copyright (C) 2026 The Noir Authors

type Line = { start: number, end: number, text: string };

// What a subtitle holds, without its words.
type TextFacts = {
    lines: number,
    // When the last line ends, and the longest time without any, in seconds.
    end: number,
    longestGap: number,
    // How many of its letters are of the language it says it is, from 0 to 1. Null for the languages that share theirs.
    ownLetters: number | null,
    // Marks that stand where a letter could not be read, for every letter.
    lost: number,
};

const ARABIC = /\p{Script=Arabic}/gu;
const CYRILLIC = /\p{Script=Cyrillic}/gu;
const CHINESE = /\p{Script=Han}/gu;
// Only the languages that are always written this way.
const LETTERS: Record<string, RegExp> = {
    ara: ARABIC, fas: ARABIC, urd: ARABIC, heb: /\p{Script=Hebrew}/gu, ell: /\p{Script=Greek}/gu, tha: /\p{Script=Thai}/gu, hin: /\p{Script=Devanagari}/gu,
    rus: CYRILLIC, ukr: CYRILLIC, bul: CYRILLIC, mkd: CYRILLIC, kor: /\p{Script=Hangul}/gu, zho: CHINESE, jpn: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu,
};
const LATIN = /\p{Script=Latin}/gu;
const LATIN_LANGUAGES = ['eng', 'fra', 'spa', 'por', 'deu', 'ita', 'nld', 'pol', 'tur', 'swe', 'dan', 'nor', 'fin', 'ces', 'hun', 'ron', 'hrv', 'ind', 'vie'];
// The second one is a question mark in the middle of a word, where an old file had a letter.
const LOST = /\uFFFD|\p{L}\?+(?=\p{L})/gu;

// Two languages in one file are fine, so a third is enough.
const LEAST_OWN = 0.3;
const MOST_LOST = 0.01;
// The last line of a whole film comes before its end by the credits, and never by more than this share of it.
const LEAST_END = 0.75;
// Other subtitles say that nobody talks at the end of this film. Without them it has to be surer.
const LEAST_END_ALONE = 0.65;
const AS_LATE = 0.9;
// Another way to divide the lines changes their number, but not by this much.
const LEAST_LINES = 0.45;
// Only the lines in another language: fewer than this in a minute of a whole film.
const LEAST_IN_A_MINUTE = 0.7;
// A hole that others do not have, in seconds.
const HOLE = 10 * 60;
// A film shorter than this can be anything, in seconds.
const SHORT = 10 * 60;

const count = (text: string, letters: RegExp) => text.match(letters)?.length ?? 0;

const readText = (lines: Line[], language: string): TextFacts => {
    const text = lines.map((line) => line.text).join('\n');
    const letters = count(text, /\p{L}/gu);
    const own = LETTERS[language] ?? (LATIN_LANGUAGES.includes(language) ? LATIN : null);
    let [end, longestGap] = [0, 0];
    for (const line of lines) {
        longestGap = Math.max(longestGap, line.start - end);
        end = Math.max(end, line.end);
    }
    return {
        lines: lines.length,
        end,
        longestGap,
        ownLetters: own === null || letters === 0 ? null : count(text, own) / letters,
        lost: letters === 0 ? 1 : count(text, LOST) / letters,
    };
};

const middle = (numbers: number[]) => numbers.slice().sort((a, b) => a - b)[Math.floor(numbers.length / 2)];

// Whether nobody would want this subtitle: its words are broken, or it has only a part of the film. The others are the
// ones that were opened for the same video, and the duration is in seconds.
const isBadText = (facts: TextFacts, others: TextFacts[], duration: number | null): boolean => {
    if (facts.lines === 0 || facts.lost > MOST_LOST) return true;
    if (facts.ownLetters !== null && facts.ownLetters < LEAST_OWN) return true;
    if (duration === null || duration < SHORT) return false;

    const isCompared = others.length >= 2;
    const usualEnd = isCompared ? Math.max(...others.map(({ end }) => Math.min(end, duration))) : duration;
    const isCutOff = isCompared ?
        facts.end < duration * LEAST_END && facts.end < usualEnd * AS_LATE
        :
        facts.end < duration * LEAST_END_ALONE;
    if (isCutOff) return true;
    const isThin = isCompared ?
        facts.lines < Math.max(...others.map(({ lines }) => lines)) * LEAST_LINES && facts.lines < middle(others.map(({ lines }) => lines)) * 0.7
        :
        facts.lines < duration / 60 * LEAST_IN_A_MINUTE;
    if (isThin) return true;
    return isCompared && facts.longestGap > HOLE && facts.longestGap > 2 * middle(others.map(({ longestGap }) => longestGap));
};

export { isBadText, readText };
export type { TextFacts };
