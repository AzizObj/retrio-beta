// Copyright (C) 2026 The Noir Authors

import { QUALITIES, getQuality } from '../Details/Streams/quality';
import readText from '../Details/Streams/readText';

// Another cut of a film has another length, so the same place in it is another moment. The usual cut has no word.
const CUTS: [string, RegExp][] = [
    ['extended', /\bextended\b/i],
    ['director', /\bdirector'?s?[\s._-]*cut\b/i],
    ['unrated', /\b(?:unrated|uncut)\b/i],
    ['final', /\bfinal[\s._-]*cut\b/i],
    ['special', /\bspecial[\s._-]*edition\b/i],
    ['ultimate', /\bultimate[\s._-]*(?:cut|edition)\b/i],
];

const HOURS_AND_MINUTES = /(\d{1,2})\s*h(?:rs?|ours?)?\s*(\d{1,2})\s*m(?:in(?:s|utes?)?)?\b/i;
const CLOCK = /\b(\d{1,2}):(\d{2}):(\d{2})\b/;
// Not the end of a longer number. A capital M alone is the size of a file.
const MINUTES = /(?:^|[^\d.])(\d{1,3})\s*(?:m|[Mm]in(?:s|utes?)?)\b/;

const MINUTE = 60 * 1000;

// An add-on rounds to the minute, and the same film starts some seconds later in another release.
const SAME_LENGTH = 90 * 1000;

// A name of a file joins its words with this, and then no word in it ends anywhere.
const apart = (text: string) => text.replace(/_/g, ' ');

// An add-on writes about its source in one of the two, and an old one in the other.
const getWords = ({ description, title }: Stream) => apart(`${readText(description)} ${readText(title)}`);

// The title of the film is in every source of it, so a word in the title changes nothing.
const getCut = (stream: Stream): string => {
    const text = `${apart(readText(stream.behaviorHints?.filename))} ${apart(readText(stream.name))} ${getWords(stream)}`;
    return CUTS.filter(([, pattern]) => pattern.test(text)).map(([cut]) => cut).join(' ');
};

// How long the video is, in milliseconds, when the add-on wrote it. Null otherwise.
const getLength = (stream: Stream): number | null => {
    const text = getWords(stream);
    const long = HOURS_AND_MINUTES.exec(text);
    if (long !== null) return (Number(long[1]) * 60 + Number(long[2])) * MINUTE;
    const clock = CLOCK.exec(text);
    if (clock !== null) return (Number(clock[1]) * 60 + Number(clock[2])) * MINUTE + Number(clock[3]) * 1000;
    const short = MINUTES.exec(text);
    return short !== null ? Number(short[1]) * MINUTE : null;
};

// Nobody can tell without both, and then the source gets its chance.
const isSameLength = (one: number | null, other: number | null): boolean => {
    return one === null || other === null || Math.abs(one - other) <= SAME_LENGTH;
};

// What tells a source from every other one. Null when it plays nothing here.
const getKey = ({ url, infoHash, fileIdx, externalUrl }: Stream): string | null => {
    if (typeof externalUrl === 'string') return null;
    if (typeof url === 'string' && url.trim() !== '') return url;
    // The same torrent is written in capitals by one add-on and without them by another.
    return typeof infoHash === 'string' && infoHash.trim() !== '' ? `${infoHash.toLowerCase()} ${fileIdx ?? ''}` : null;
};

// A torrent shows the address of the person to everybody who has it, and a link does not. So one never stands in for
// the other.
const isTorrent = ({ url, infoHash }: Stream): boolean => typeof infoHash === 'string' || /^\s*magnet:/i.test(url ?? '');

// The film stays at the same moment in the other source, so another cut or another length is never the same film.
const isSameFilm = (stopped: Stream, candidate: Stream): boolean => {
    return getCut(candidate) === getCut(stopped) && isSameLength(getLength(stopped), getLength(candidate));
};

// Nobody can tell without both.
const canBeSamePicture = (stopped: Stream, candidate: Stream): boolean => {
    const [one, other] = [getQuality(stopped), getQuality(candidate)];
    return one === null || other === null || one === other;
};

// The same file from somebody else, then the group that the add-on gave it, then the same quality, then the rest.
const getDistance = (stopped: Stream, candidate: Stream): number => {
    // Some add-ons have one name, or one group, for everything that they give.
    if (!canBeSamePicture(stopped, candidate)) return 3;
    const filename = stopped.behaviorHints?.filename;
    if (filename && candidate.behaviorHints?.filename === filename) return 0;
    const group = stopped.behaviorHints?.bingeGroup;
    if (group && candidate.behaviorHints?.bingeGroup === group) return 1;
    const quality = getQuality(stopped);
    return quality !== null && getQuality(candidate) === quality ? 2 : 3;
};

// Whether a person who chose the one gets what they chose from the other: the same picture, at least.
const isAlike = (stopped: Stream, candidate: Stream): boolean => getDistance(stopped, candidate) < 3;

// How many steps the picture of the one is under that of the other. Null when it is not under it, or nobody knows.
const getStepsDown = (stopped: Stream, candidate: Stream): number | null => {
    const [from, to] = [stopped, candidate].map((stream) => QUALITIES.indexOf(getQuality(stream) ?? ''));
    return from >= 0 && to > from ? to - from : null;
};

// The sources that can go on where one stopped, the most alike first. Those alike keep the order that the person gave them. One that
// begins from the start can be another film, with another length: the right episode after a wrong one.
const listNextSources = (stopped: Stream, streams: Stream[], tried: string[], canBeAnotherFilm = false): Stream[] => {
    const used = [getKey(stopped), ...tried];
    return streams
        .filter((candidate) => {
            const key = getKey(candidate);
            return key !== null && !used.includes(key) && isTorrent(candidate) === isTorrent(stopped) &&
                (canBeAnotherFilm || isSameFilm(stopped, candidate));
        })
        .map((candidate, place) => ({ candidate, place, distance: getDistance(stopped, candidate) }))
        .sort((a, b) => a.distance - b.distance || a.place - b.place)
        .map(({ candidate }) => candidate);
};

export { canBeSamePicture, getCut, getKey, getLength, getStepsDown, isAlike, isSameFilm, isSameLength, isTorrent, listNextSources };
