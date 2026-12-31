// Copyright (C) 2026 The Noir Authors

import { getReleaseYear, parseRuntime, toPlainDigits } from 'stremio/common/format';
import { getCut, getLength } from '../../Player/nextSource';
import { DOUBTFUL, FINE, GRADES, LATER, type Note, type Verdict } from './rightEpisode';
import { ALL_FACTS, CHANNELS, TAG, getName, plain } from './sourceName';

// An add-on can have the first part under the second one, or the old film under the new one with the same name. What gives it away is
// the number, the year and the name in the name of the file, and how long the file is. A name that cannot be read says nothing.

type Film = {
    name: string,
    year: number | null,
    // In milliseconds.
    length: number | null,
};

const MINUTE = 60 * 1000;

type Details = Pick<MetaItemPreview, 'type' | 'name' | 'releaseInfo' | 'released' | 'runtime'>;

// Null for all that is no film.
const readFilm = (details: Details | null): Film | null => {
    if (!details || details.type !== 'movie' || typeof details.name !== 'string') return null;
    const { name, releaseInfo, released, runtime } = details;
    const written = /(?:19|20)\d\d/.exec(releaseInfo ?? '');
    const year = written !== null ? Number(written[0]) : getReleaseYear(released);
    return { name, year, length: parseRuntime(runtime) || null };
};

type Title = {
    words: string[],
    // The words before the number, the number, and the words after it: 2 in "Rocky II" and in "Kill Bill: Vol. 2". Null for a film
    // without one.
    base: string[],
    number: number | null,
    // A word such as "Part" stands before it.
    isMarked: boolean,
    rest: string[],
    // The years that are words of the name.
    years: string[],
};

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii'];
const COUNTED = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ARABIC = ['الاول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];
const MARKERS = 'part|pt|p|vol|volume|volumen|chapter|episode|episodio|parte|partie|teil|capitulo|capitolo|chapitre|kapitel';
const MARKER = new RegExp(`^(?:${MARKERS}|часть|том|глава|эпизод|الجزء|جزء|الفصل)$`);
// "Part2", "Vol2", "p2".
const GLUED = new RegExp(`(?<![\\p{L}\\p{N}])(${MARKERS})(\\d{1,2})(?![\\p{L}\\p{N}])`, 'gu');
const ARTICLE = /^(?:the|a|an)$/;
const YEAR = /^(?:19|20)\d\d$/;
// "2001-2011", "1-8", "2 in 1": all of the films together. "2006-10-11" is a day.
const RANGE = /(?<![\p{L}\d.-])(?:(?:19|20)\d\d\s*[-–—]\s*(?:19|20)?\d\d|\d\s*[-–—]\s*\d{1,2}|\d{1,2}[ ._-]?in[ ._-]?1)(?![\p{L}\d-])/iu;
const PACK = /^(?:collect(?:ion)?|saga|[a-z]*(?:logy|logia|logie)|трилогия|дилогия|антология|filmography|films|movies|pack|boxset)$/;
const EPISODE = /(?:^|[^\p{L}\p{N}])s\d{1,2}[ ._-]*e\d{1,3}(?!\d)/iu;
// "With Sample" and "+ Deleted Scenes" are the whole film.
const SAMPLE = /^sample(?![\p{L}\p{N}])|(?<!with|incl?|\+)[ ._-]sample$/iu;
const EXTRA = /(?<![\p{L}\p{N}])(?:trailers?|teasers?|featurettes?|making[ ._-]+of|behind[ ._-]+the[ ._-]+scenes|deleted[ ._-]+scenes?|gag[ ._-]+reel|bloopers)(?![\p{L}\p{N}])/iu;
const WITH = /(?:(?<![\p{L}])(?:with|incl(?:udes|uding)?|plus|and)|[+&,])[ ._-]*(?:\p{L}+[ ._-]+){0,2}$/iu;
// The same film again, years later.
const AGAIN = /(?<![\p{L}\p{N}])(?:(?:final|director'?s?|special|ultimate|extended|theatrical|rogue|international)[ ._-]*(?:cut|edition|version)|remaster(?:ed)?|restored|restoration|anniversary|extended|unrated|uncut|encore|re-?release|3d)(?![\p{L}\p{N}])/iu;
// What can stand behind the name of a film without making it another name.
const EDITION = /^(?:imax|open|matte|3d|h?sbs|h?ou|half|full|wide|screen|frame|cut|edition|version|extended|theatrical|directors?|final|special|ultimate|unrated|uncut|remaster(?:ed)?|restored|restoration|anniversary|\d+(?:st|nd|rd|th)|collectors|criterion|complete|movie|film|original|sub|subs|subbed|dubbed|eng|english|web|the|of|a)$/;
// "1920x1080", "10 bit", "60 fps", "8 GB", "35 Aniversario" and the "P8" of Dolby Vision are no parts and no years.
const PICTURE = /(?<!\d)(1280|1920|2048|2560|3840|4096)\s*[x×. _-]\s*\d{3,4}(?!\d)/gi;
const AMOUNT = /(?<!\d)\d+(?:[.,]\d+)?[ ._-]?(?:bits?|fps|[gm]i?b|(?:st|nd|rd|th|º|°)?[ ._-]*(?:ann?ivers\p{L}*|years?|jahre|лет))(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])p[578](?:[ ._]\d)?(?![\p{L}\p{N}])/giu;
// No film has more parts. A higher number is a year, or an anniversary.
const MOST_PARTS = 20;
// No name is longer. Somebody can send one that is.
const LONGEST = 400;

const withoutArticle = (words: string[]) => words.length > 1 && ARTICLE.test(words[0]) ? words.slice(1) : words;

const toWords = (text: string) => withoutArticle(plain(toPlainDigits(text)).replace(GLUED, '$1 $2').split(' ').filter(Boolean));

const toNumber = (word: string | undefined, isMarked: boolean): number | null => {
    if (word === undefined) return null;
    if (/^\d{1,2}$/.test(word)) return Number(word) || null;
    const roman = ROMAN.indexOf(word);
    // A single letter can be a word of anything.
    if (roman >= 0 && (isMarked || word.length > 1)) return roman + 1;
    if (!isMarked) return null;
    const counted = Math.max(COUNTED.indexOf(word), ARABIC.indexOf(word), ARABIC.indexOf(word.replace(/[ةى]$/, '')));
    return counted >= 0 ? counted + 1 : null;
};

type Found = { number: number, end: number };

// The number that stands there, with or without a word before it.
const readNumber = (words: string[], at: number): Found | null => {
    const isMarked = MARKER.test(words[at] ?? '');
    const place = isMarked ? at + 1 : at;
    const number = toNumber(words[place], isMarked);
    return number !== null ? { number, end: place + 1 } : null;
};

const readTitle = (name: string): Title => {
    const words = toWords(name.slice(0, LONGEST));
    const years = words.filter((word) => YEAR.test(word));
    // "Henry IV, Part 1" is the first part.
    const places = words.map((_word, at) => at).slice(1);
    const at = places.find((place) => MARKER.test(words[place]) && readNumber(words, place) !== null) ?? places.find((place) => readNumber(words, place) !== null);
    const found = at !== undefined ? readNumber(words, at) : null;
    if (found !== null) {
        return { words, base: words.slice(0, at), number: found.number, isMarked: MARKER.test(words[at ?? 0]), rest: withoutArticle(words.slice(found.end)), years };
    }
    return { words, base: words, number: null, isMarked: false, rest: [], years };
};

const find = (words: string[], wanted: string[]): number => {
    if (wanted.length === 0) return -1;
    for (let at = 0; at + wanted.length <= words.length; at++) {
        if (wanted.every((word, index) => words[at + index] === word)) return at;
    }
    return -1;
};

type Says = 'this' | 'later' | 'other' | 'maybe' | null;

// "Vol. 1 & 2", "Part 1 Part 2": every number that follows the first one.
const readJoined = (words: string[], first: Found): number[] => {
    const numbers = [first.number];
    let next = readNumber(words, first.end);
    while (next !== null && next.number === numbers[numbers.length - 1] + 1) {
        numbers.push(next.number);
        next = readNumber(words, next.end);
    }
    return numbers;
};

type Reading = {
    says: Says,
    // The number that it gives the film.
    number: number | null,
    // What its years are against the one of the film. Null when it has none, or when they say nothing.
    year: 'this' | 'earlier' | 'later' | null,
};

const NOTHING: Reading = { says: null, number: null, year: null };

const withoutAmounts = (text: string, title: Title) => {
    const name = title.words.join(' ');
    return text
        .replace(PICTURE, (all, width) => title.years.includes(width) ? all : ' ')
        .replace(AMOUNT, ' ')
        // "Evangelion 2.0" has them in its name.
        .replace(CHANNELS, (all) => name.includes(plain(all)) ? all : ' ');
};

// Whether nothing but the name stands before the facts. "The Matrix Revisited" and "It Comes at Night" have the name of a film in them.
const isWholeName = (text: string, words: string[], start: number, end: number, title: Title): boolean => {
    if (start > 0 && end - start < 2) return false;
    const facts = text.search(ALL_FACTS);
    const named = facts >= 0 ? toWords(text.slice(0, facts)).length : words.length;
    const stop = words.findIndex((word, index) => index >= end && (YEAR.test(word) || word === 'aka'));
    const isLatin = /[a-z]/.test(title.words.join(''));
    return words.slice(end, stop >= 0 ? Math.min(stop, named) : named)
        // The same name in another alphabet.
        .every((word) => EDITION.test(word) || TAG.test(word) || isLatin && !/[a-z]/.test(word));
};

const read = (whole: string, film: Film, title: Title, lastYear: number): Reading => {
    const text = withoutAmounts(whole.slice(0, LONGEST), title);
    const words = toWords(text);
    if (words.length === 0) return NOTHING;
    if (EPISODE.test(text)) return { ...NOTHING, says: 'other' };
    if (RANGE.test(text) || words.some((word) => PACK.test(word) && !title.words.includes(word))) return NOTHING;

    const full = find(words, title.words);
    const start = full >= 0 ? full : find(words, title.base);
    const end = start + (full >= 0 ? title.words : title.base).length;
    // The year can be the name of the film too: "1917", "2012".
    const others = full >= 0 ? [...words.slice(0, full), ...words.slice(end)] : words.filter((word) => !title.years.includes(word));
    const years = others.filter((word) => YEAR.test(word)).map(Number).filter((year) => year <= lastYear);
    // "1920-film" is the name of a group.
    if (full !== 0 && YEAR.test(words[0]) && years[0] === Number(words[0]) && Math.abs(years[0] - (film.year ?? 0)) > 1) years.shift();
    const made = film.year;
    const isAway = made !== null && years.length > 0 && years.every((year) => Math.abs(year - made) > 1);
    // An old film can come out again, and nobody made it before its time.
    const isEarlier = isAway && years.some((year) => year < (made ?? year));
    const isOther = isEarlier || isAway && !AGAIN.test(text);
    const year = isEarlier ? 'earlier' : isOther ? 'later' : made !== null && years.includes(made) ? 'this' : null;
    const say = (says: Says, number: number | null = null): Reading => ({ says, number, year });
    const sayYear = (number: number | null = null) => say(isEarlier ? 'other' : 'maybe', number);
    const hasRest = title.rest.length > 0 && find(words.slice(Math.max(0, start >= 0 ? start + title.base.length : 0)), title.rest) >= 0;

    if (start >= 0) {
        // "The Harbour 7 Part 1": the number of the part is the one that the title has.
        const after = start + title.base.length;
        const isPlain = title.isMarked && !MARKER.test(words[after] ?? '') && MARKER.test(words[after + 1] ?? '');
        const found = isPlain && readNumber(words, after + 1) || readNumber(words, after);
        if (found !== null && (found.number <= MOST_PARTS || found.number === title.number)) {
            const numbers = readJoined(words, found);
            const wanted = title.number ?? 1;
            if (numbers[0] === wanted) return isOther ? sayYear(wanted) : say('this', wanted);
            if (numbers.includes(wanted)) return say('later', numbers[0]);
            // Whoever counts wrong still has the rest of the name and the year of the film.
            return hasRest && year === 'this' ? say('this') : say('other', numbers[0]);
        }
        if (isOther) return sayYear();
        if (hasRest) return say('this');
        // "Parte Due": there is a number, and nobody here can read it.
        if (full < 0 && MARKER.test(words[after] ?? '')) return say(null);
        if (!isWholeName(text, words, start, end, title)) return say(null);
        // It has the name without the number, so it can be the first film.
        return say(full >= 0 || title.number === 1 || year === 'this' ? 'this' : 'maybe');
    }

    if (hasRest && title.rest.length > 1 && !isOther) return say('this');
    // The name is in another language, and its number is the same in all of them.
    const at = title.number !== null ? words.findIndex((word, index) => index > 0 && MARKER.test(word) && readNumber(words, index) !== null) : -1;
    const part = at > 0 ? readNumber(words, at) : null;
    if (part !== null && title.number !== null) {
        const isPart = readJoined(words, part).includes(title.number);
        if (year === 'this') return say(isPart ? 'this' : null);
        if (!isPart) return say('other');
    }
    // The year alone says nothing: many films are of the same one. Another country can have had it a little later.
    const isLater = made !== null && years.some((other) => other > made && other <= made + 3);
    return say(isOther && !isLater ? 'maybe' : null);
};

const isExtra = (text: string, title: Title): boolean => {
    if (SAMPLE.test(text)) return true;
    const found = EXTRA.exec(text);
    return found !== null && !title.words.join(' ').includes(plain(found[0])) && !WITH.test(text.slice(0, found.index));
};

// What an add-on writes first is the name of the release that the file is in.
const getRelease = ({ description, title }: Stream) => (description || title || '').split('\n')[0].slice(0, LONGEST);

const readStream = (stream: Stream, film: Film, title: Title, lastYear: number): Reading => {
    const name = getName(stream).slice(0, LONGEST);
    const release = getRelease(stream);
    if (isExtra(name !== '' ? name : release, title)) return { ...NOTHING, says: 'other' };
    const [file, around] = [read(name, film, title, lastYear), read(release, film, title, lastYear)];
    if (file.says === null) {
        // The files of a release with more than one film are not all of them in one, and one with the year of the film is not to
        // blame for the year of its release.
        const isAbout = around.says === 'this' || around.says !== 'later' && file.year !== 'this';
        return isAbout ? around : { ...around, says: null };
    }
    // The release can know what the file only leaves open: that the film came out again, or that the number is one of its own.
    const isOpen = file.says === 'maybe' && file.number === null && around.says === 'this' ||
        file.says === 'other' && file.number !== null && file.year === null && title.number === null && around.number === file.number;
    if (isOpen && around.year === 'this') return { ...around, says: 'this' };
    return file.says === 'maybe' && file.year === 'later' && AGAIN.test(release) ? { ...file, says: null } : file;
};

// "Star Wars" is "Star Wars: Episode IV" in most names, and those with the year show that it is the same film. One wrong year among
// many right ones shows nothing.
const getOwnNumbers = (readings: Map<Stream, Reading>): Set<number> => {
    const names = new Map<number, { here: Set<string>, away: Set<string> }>();
    readings.forEach(({ number, year }, stream) => {
        if (number === null || year === null) return;
        const known = names.get(number) ?? { here: new Set(), away: new Set() };
        names.set(number, known);
        known[year === 'this' ? 'here' : 'away'].add(getName(stream) || getRelease(stream));
    });
    return new Set(Array.from(names).filter(([, { here, away }]) => here.size > away.size).map(([number]) => number));
};

// Its name says nothing, so one that says that it is the film comes before it. It is as good as any when nobody says so.
const UNKNOWN: Verdict = { grade: LATER, sure: true, note: null };

const SHORT = -0.35;
const NEAR = 0.05;
// Another cut has its own word, and a film is counted with or without its last names.
const FAR = 0.1;

const judgeFilm = (streams: readonly Stream[], film: Film): Map<Stream, Verdict> => {
    const title = readTitle(film.name);
    if (title.words.length === 0) return new Map();
    const getDifference = (stream: Stream) => {
        const length = getLength(stream);
        return length !== null && film.length !== null ? length / film.length - 1 : null;
    };
    const lastYear = new Date().getFullYear() + 1;
    const readings = new Map(streams.map((stream): [Stream, Reading] => [stream, readStream(stream, film, title, lastYear)]));
    const own = title.number === null ? getOwnNumbers(readings) : new Set<number>();
    // The length that the film should have is right when some file has it.
    const isLengthKnown = streams.some((stream) => Math.abs(getDifference(stream) ?? 1) <= NEAR);
    const getNoteOfLength = (stream: Stream, says: Says): Note | null => {
        const difference = getDifference(stream);
        if (difference === null) return null;
        if (difference < SHORT) return 'partFilm';
        return says === null && Math.abs(difference) > FAR && getCut(stream) === '' ? 'maybeFilm' : null;
    };
    return new Map(streams.map((stream): [Stream, Verdict] => {
        const { says, number, year } = readings.get(stream) ?? NOTHING;
        const isOwn = number !== null && own.has(number) && year !== 'earlier';
        if ((says === 'other' || says === 'maybe') && !isOwn) {
            const note = says === 'other' ? 'otherFilm' : 'maybeFilm';
            // Another add-on can still show that the number is one of this film.
            return [stream, { grade: GRADES[note], sure: number === null || title.number !== null, note }];
        }
        const odd = getNoteOfLength(stream, says);
        const note = odd !== null && isLengthKnown ? odd : says === 'later' ? 'laterFilm' : null;
        if (note !== null) return [stream, { grade: GRADES[note], sure: true, note }];
        // A file with the right length can still come, and show that this one has another.
        return [stream, { ...says === 'this' || isOwn ? FINE : UNKNOWN, sure: odd === null }];
    }));
};

// No list of films is right to the minute.
const LEAST = 8 * MINUTE;

// How many minutes the file has more than the film, or less, when that is too much for the same film. Null when it fits, when nobody
// can say, and when the person has read already that it can be another one.
const getOddMinutes = (stream: Stream | null, film: Film | null, duration: number | null, isStrange = false): number | null => {
    if (stream === null || film === null || film.length === null || duration === null || !(duration > 0) || !isFinite(duration)) return null;
    const more = duration - film.length;
    const share = more / film.length;
    const grade = judgeFilm([stream], film).get(stream)?.grade ?? LATER;
    if (Math.abs(more) < LEAST || Math.abs(share) <= FAR || grade >= DOUBTFUL) return null;
    // Whoever makes another cut says so, and a name that says which film it is counts more than a length from a list. The
    // subtitles count more than both: none of them is about what is heard.
    const isNamed = grade === FINE.grade || getCut(stream) !== '';
    return isStrange || share < SHORT || !isNamed ? Math.round(more / MINUTE) : null;
};

export type { Film };
export { getOddMinutes, readFilm };
export default judgeFilm;
