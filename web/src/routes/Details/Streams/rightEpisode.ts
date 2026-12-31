// Copyright (C) 2026 The Noir Authors

import { getLength } from '../../Player/nextSource';
import { ALL_FACTS, FACTS, TAG, getName, plain } from './sourceName';

// The same series is counted in more than one way: a long episode is one here and two there, and from it on every number
// is another episode. An add-on finds a file by its number, so it brings the wrong one and nobody notices. What gives it
// away is the title in the name of the file, and how long the file is.

type Episode = Pick<Video, 'id' | 'title'> & { season?: number, episode?: number };

// A film has no other episodes, and nobody counts those of a channel.
export const hasEpisodes = (type: string | null | undefined) => type !== 'movie' && type !== 'tv' && type !== 'channel';

// An add-on can bring another episode, or another film.
export const canBeAnother = (type: string | null | undefined) => type !== 'tv' && type !== 'channel';

// From the one to trust to the one never to play by itself.
export const RIGHT = 0;
// The episode is in it, after another one. Or it is a film, and its name does not say which one.
export const LATER = 1;
// Nothing says which episode it is, and other files with this number are another one. Or it is only a part of it.
export const DOUBTFUL = 2;
export const WRONG = 3;

export type Verdict = {
    grade: typeof RIGHT | typeof LATER | typeof DOUBTFUL | typeof WRONG,
    // No other source can change it.
    sure: boolean,
    // What the person has to know before they take it.
    note: Note | null,
};

export type Note = 'other' | 'maybe' | 'part' | 'later' | 'otherFilm' | 'maybeFilm' | 'partFilm' | 'laterFilm';

const GRADES: Record<Note, Verdict['grade']> = {
    other: WRONG, maybe: DOUBTFUL, part: DOUBTFUL, later: LATER,
    otherFilm: WRONG, maybeFilm: DOUBTFUL, partFilm: DOUBTFUL, laterFilm: LATER,
};

const FINE: Verdict = { grade: RIGHT, sure: true, note: null };

// "S03E14", "S03.E14", "T03E14", "3x14", "[3.14]".
const NUMBER = /(?:\b|_)(?:[st](\d{1,2})[ ._-]*e(?:p?[ ._-]*)?(\d{1,4})|(\d{1,2})x(\d{2,3}))|\[(\d{1,2})\.(\d{2})\]/i;
// The next episode in the same file: "E13", "-E13", " & E13", "-S03E13", "-3x13".
const NEXT = /^[ ._]*(?:[-&+~]|and)?[ ._]*(?:(?:s\d{1,2}[ ._]*)?ep?(\d{1,4})|\d{1,2}x(\d{2,3}))/i;
// "-13" as well, but only close to the number before it: in "S02E09 - 4 Days Out" the title begins with a number.
const NEXT_BARE = /^[-&+~](\d{1,3})(?![\da-z])/i;
// No file has more episodes than that.
const MOST_JOINED = 5;
// What stands between the name of the series and the title of the episode when no season does: " - 1085 (", "E05", a date.
// Nobody knows how these are counted, so they only show where the title begins.
const MARK = /[ ._]-[ ._]+\d{1,4}(?:v\d)?(?=$|[ ._]*[[(]|[ ._]+-[ ._])|(?:\b|_)ep?[ ._]?\d{2,4}(?:v\d)?(?=$|[^\da-z])|\b(?:19|20)\d{2}[ ._-](?:0\d|1[0-2])[ ._-](?:[0-2]\d|3[01])\b/i;

// "Fun Run (2)", "Goodbye, Toby Part 1", "Christmas Pt.2".
const PART = /\s*(?:[([]\s*(?:(?:part|pt)\b[ ._]*)?(\d|i{1,3})\s*[)\]]|\b(?:part|pt)\b[ ._]*(\d|i{1,3}|one|two|three))\s*$/i;
const PART_INSIDE = /\b(?:part|pt)\b[ ._]*(\d|i{1,3}|one|two|three)\b/i;
const PART_IN_BRACKETS = /[([]\s*(\d|i{1,3})\s*[)\]]/i;
const PART_NAMES: Record<string, number> = { i: 1, ii: 2, iii: 3, one: 1, two: 2, three: 3 };
// A name that any episode of any series can have says nothing.
const NO_NAME = /^(?:(?:episode|chapter|part|folge|episodio|capitulo|épisode|day|week|night|round|lesson|hour)\s*)?(?:\d+|[ivx]+)$|^(?:tba|tbd|pilot|finale|special|untitled)$/;

// Null for what is no part of anything.
const toPart = (found: RegExpExecArray | null): number | null => {
    const part = found?.[1] ?? found?.[2];
    return part === undefined ? null : PART_NAMES[part.toLowerCase()] ?? Number(part);
};

const ARTICLE = /^(?:the|a|an)$/;

// One list has the article and another one leaves it out. "The Job" is enough to know it by, and "Job" alone is not.
const withoutArticle = (words: string) => words.replace(/^(?:the|a|an) (?=.{4})/, '');

const toBase = (title: string) => withoutArticle(plain(title.replace(PART, '')));

type EpisodeNumber = { season: number, episode: number };

// The numbers that the add-ons know the episode by. The page can show others. An id of a list of anime has its own number
// where others have the season.
const getNumber = ({ id, season, episode }: Episode): EpisodeNumber | null => {
    const found = /^(?:tt\d+|[a-z]+:\d+):(\d+):(\d+)$/i.exec(id);
    if (found !== null) return { season: Number(found[1]), episode: Number(found[2]) };
    return typeof season === 'number' && typeof episode === 'number' ? { season, episode } : null;
};

const toKey = (season: number, episode: number) => `${season}:${episode}`;

type Titles = {
    // Every episode that has the title. The parts of one story share it.
    byBase: Map<string, Episode[]>,
    // The most words that one of them has.
    longest: number,
    numbers: Set<string>,
};

const known = new WeakMap<readonly Episode[], Titles>();

const readTitles = (videos: readonly Episode[]): Titles => {
    const saved = known.get(videos);
    if (saved !== undefined) return saved;
    const titles: Titles = { byBase: new Map(), longest: 0, numbers: new Set() };
    videos.forEach((video) => {
        const number = getNumber(video);
        if (number !== null) titles.numbers.add(toKey(number.season, number.episode));
        const base = toBase(video.title ?? '');
        if (base.length < 4 || NO_NAME.test(base)) return;
        const same = titles.byBase.get(base);
        if (same !== undefined) same.push(video);
        else titles.byBase.set(base, [video]);
        titles.longest = Math.max(titles.longest, base.split(' ').length);
    });
    known.set(videos, titles);
    return titles;
};

// No release has a word as long as a key.
const LONG_WORD = /[^ ]{25}/;

type Split = {
    // Both numbers are the same for a file with one episode.
    season: number | null,
    first: number | null,
    last: number | null,
    // The words before the number of the episode, and after it. Without a number, all of them can be the title.
    before: string,
    after: string,
    isMarked: boolean,
};

const split = (name: string): Split => {
    const found = NUMBER.exec(name);
    if (found === null) {
        const mark = MARK.exec(name);
        const [before, after] = mark !== null ? [name.slice(0, mark.index), name.slice(mark.index + mark[0].length)] : ['', name];
        return { season: null, first: null, last: null, before, after, isMarked: mark !== null };
    }

    const first = Number(found[2] ?? found[4] ?? found[6]);
    let last = first;
    let after = name.slice(found.index + found[0].length);
    for (let next = NEXT.exec(after) ?? NEXT_BARE.exec(after); next !== null; next = NEXT.exec(after) ?? NEXT_BARE.exec(after)) {
        const number = Number(next[1] ?? next[2]);
        if (number <= last || number > first + MOST_JOINED) break;
        last = number;
        after = after.slice(next[0].length);
    }
    return { season: Number(found[1] ?? found[3] ?? found[5]), first, last, before: name.slice(0, found.index), after: after.replace(/^v\d\b/i, ''), isMarked: true };
};

type Name = Pick<Split, 'season' | 'first' | 'last' | 'isMarked'> & {
    // What can be the title of the episode, and the same with the words that are a title only for whoever looks for it.
    words: string[],
    allWords: string[],
    // It says that it is a part, and which one.
    part: boolean,
    partNumber: number | null,
};

const readName = (stream: Stream): Name => {
    const { season, first, last, after, isMarked } = split(getName(stream));
    const upTo = (facts: RegExp) => {
        const end = after.search(facts);
        return end >= 0 ? after.slice(0, end) : after;
    };
    const toWords = (text: string) => plain(text).split(' ').filter(Boolean);
    const [about, all] = [upTo(ALL_FACTS), upTo(FACTS)];
    const inside = toPart(PART_INSIDE.exec(all.replace(/[._]/g, ' ')));
    return {
        season, first, last, isMarked,
        words: toWords(about),
        allWords: toWords(all),
        part: inside !== null,
        partNumber: inside ?? toPart(PART_IN_BRACKETS.exec(all)),
    };
};

// The titles that the words say, in the order that they come in. The longest one wins where two begin alike.
const findTitles = (words: string[], { byBase, longest }: Titles): { base: string, at: number }[] => {
    const found = [];
    for (let at = 0; at < words.length; at++) {
        for (let count = Math.min(longest, words.length - at); count > 0; count--) {
            const base = words.slice(at, at + count).join(' ');
            if (byBase.has(base)) {
                found.push({ base, at });
                at += count - 1;
                break;
            }
        }
    }
    return found;
};

// What the files of one release have in common: the words before the number and after the title. Null when there are none
// of these, because nobody can tell the release then.
const getPack = (stream: Stream): string | null => {
    const { before, after, isMarked } = split(getName(stream));
    const facts = after.search(ALL_FACTS);
    const pack = isMarked && facts >= 0 ? `${plain(before)} # ${plain(after.slice(facts))}` : null;
    return pack === null || LONG_WORD.test(pack) ? null : pack;
};

type Reading = Name & {
    stream: Stream,
    // What its name says about the episode: this one first, this one after another, another one. Null when it says nothing.
    says: 'this' | 'later' | 'other' | null,
};

const has = ({ season, first, last }: Name, number: EpisodeNumber | null) => number !== null && season === number.season &&
    first !== null && last !== null && first <= number.episode && number.episode <= last;

// Several episodes have the title, so it takes the part or the number to tell them from each other.
const tellApart = (name: Name, video: Episode, others: Episode[]): Reading['says'] => {
    const part = toPart(PART.exec(video.title ?? ''));
    if (part !== null && name.partNumber !== null) return part === name.partNumber ? 'this' : 'other';
    if (!others.some((other) => has(name, getNumber(other)))) return has(name, getNumber(video)) ? 'this' : null;
    if (!has(name, getNumber(video))) return 'other';
    return name.first === getNumber(video)?.episode ? 'this' : 'later';
};

const read = (stream: Stream, video: Episode, wanted: string, titles: Titles): Reading => {
    const name = readName(stream);
    const same = titles.byBase.get(wanted);
    // Without a number before it, what stands first is the name of the series, and one of its episodes can have that too.
    const isTitle = (words: string[]) => ({ at }: { at: number }) => name.isMarked || at > (ARTICLE.test(words[0]) ? 1 : 0);
    const found = findTitles(name.allWords, titles).filter(isTitle(name.allWords));
    const place = found.findIndex(({ base }) => base === wanted);
    if (place > 0) return { ...name, stream, says: 'later' };
    if (place === 0) return { ...name, stream, says: same !== undefined && same.length > 1 ? tellApart(name, video, same.filter((other) => other !== video)) : 'this' };
    // Nobody can say that a file is wrong when the title of the episode is not known.
    if (same === undefined) return { ...name, stream, says: null };
    // After the number the title comes first: what stands later is something else. And without one, a short title can be a
    // word of anything.
    const start = name.words.findIndex((word) => !TAG.test(word));
    const isFirst = (at: number) => at === start || at === start + 1 && ARTICLE.test(name.words[start]);
    const other = findTitles(name.words, titles).filter(isTitle(name.words))
        .find(({ base, at }) => name.isMarked ? isFirst(at) : base.length >= 8 && base.includes(' '));
    return { ...name, stream, says: other !== undefined ? 'other' : null };
};

// An add-on rounds, and the end of the same episode is a little longer from somebody else.
const NEAR = 2 * 60 * 1000;
const ENOUGH = 3;
// Of so many files that say their title, this many are another episode when the series is counted in two ways.
const TWO_WAYS = 1 / 12;

const getMiddle = (lengths: number[]) => lengths.length >= ENOUGH ? [...lengths].sort((a, b) => a - b)[lengths.length >> 1] : null;

// What every source is worth for this episode. Films, and a series that nobody can compare with, have only fine ones.
const judge = (streams: readonly Stream[], video: Episode | null, videos: readonly Episode[]): Map<Stream, Verdict> => {
    if (video === null || videos.length < 2) return new Map();
    const titles = readTitles(videos);
    const wanted = toBase(video.title ?? '');
    const number = getNumber(video);
    const readings = streams.map((stream) => read(stream, video, wanted, titles));

    // A part of an episode that others have as a whole.
    const isWhole = PART.exec(video.title ?? '') === null;
    const isPart = ({ part, says }: Reading) => part && says === 'this' && isWhole;
    const named = readings.filter((reading) => reading.says === 'this' && !isPart(reading));
    const lengths = named.map(({ stream }) => getLength(stream)).filter((length): length is number => length !== null);
    const whole = getMiddle(lengths);
    const isNumbered = (name: Name) => has(name, number);
    const others = readings.filter((reading) => reading.says === 'other' && isNumbered(reading)).length;
    const countsTwoWays = others > 0 && others / (others + named.length) >= TWO_WAYS;

    const isShort = (length: number | null) => whole !== null && length !== null && length < whole * 0.65;
    // The episode is in two files under this number, so one that does not say how long it is can be half of it as well.
    const isSplit = readings.some((reading) => reading.says === null && isNumbered(reading) && isShort(getLength(reading.stream)));

    // Without the title of the episode there is nothing to find out, and with enough of them that agree there is nothing left.
    const isSettled = !titles.byBase.has(wanted) || named.length >= ENOUGH && others === 0;
    const getNote = (reading: Reading): Note | null => {
        const { stream, says, season, first, last } = reading;
        // A file with two episodes has the title of one of them only now and then.
        const isJoined = first !== null && last !== null && last > first;
        if (says === 'other') return isJoined && isNumbered(reading) ? 'maybe' : 'other';
        const length = getLength(stream);
        if (isPart(reading) || isShort(length)) return 'part';
        if (says === 'later') return 'later';
        if (says === 'this') return null;
        const isOdd = whole !== null && length !== null && lengths.every((other) => Math.abs(other - length) > NEAR);
        // Another number of the same season, which nobody explains.
        const isOtherNumber = number !== null && season !== null && season === number.season && first !== null && !isNumbered(reading) &&
            titles.numbers.has(toKey(season, first));
        return countsTwoWays || isOdd || isOtherNumber || isSplit && length === null ? 'maybe' : null;
    };

    return new Map(readings.map((reading): [Stream, Verdict] => {
        const note = getNote(reading);
        return [reading.stream, { grade: note === null ? RIGHT : GRADES[note], sure: isSettled || reading.says !== null, note }];
    }));
};

// Whether the minute of one source is the same moment in another one. The one of another episode never is. Whoever goes on from
// the right one to a doubtful one did it by hand, and they know better.
const isSamePlace = (from: Verdict, to: Verdict): boolean => from.note === to.note || from.grade < WRONG && to.grade >= DOUBTFUL;

export type { Episode };
export { FINE, GRADES, getPack, isSamePlace, judge };
