// Copyright (C) 2026 The Noir Authors

import getAddonUrl from 'stremio/common/addonUrl';
import { DOUBTFUL, FINE, WRONG, isSamePlace, judge, type Episode } from '../Details/Streams/rightEpisode';
import judgeFilm, { type Film } from '../Details/Streams/rightFilm';
import { findSameRelease } from '../Details/Streams/sameRelease';
import { canBeSamePicture, getKey, getStepsDown, isAlike, isSameFilm, isTorrent, listNextSources } from './nextSource';

// Some add-ons ask many others first.
const PATIENCE = 20 * 1000;

// A source that never played has nobody waiting this long for the one after it. The add-on answered a moment ago, so
// it has the answer at hand.
const SHORT_PATIENCE = 5 * 1000;

// After this many sources stopped one after the other, the sources are not what is wrong.
const MOST_SOURCES = 3;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown) => value === undefined || value === null || typeof value === 'string';

// An add-on is somebody else's program, and it can answer anything. The core leaves out a source with a number for a name too.
const isStream = (value: unknown): value is Stream => {
    if (!isObject(value)) return false;
    const { name, title, description, url, infoHash, externalUrl, behaviorHints: hints } = value;
    return [name, title, description, url, infoHash, externalUrl].every(isText) &&
        (hints === undefined || hints === null || isObject(hints) && isText(hints.filename) && isText(hints.bingeGroup));
};

// Asks the add-on that gave a source for all that it has now. An answer that was kept from before has the old links,
// so it is only good enough when the links cannot have run out yet.
const askForSources = async ({ base, path }: ResourceRequest, isFresh: boolean, signal: AbortSignal, longest = PATIENCE): Promise<Stream[]> => {
    const url = getAddonUrl(base, path.resource, path.type, path.id);
    if (url === null) return [];
    const patience = AbortSignal.timeout(isFresh ? longest : SHORT_PATIENCE);
    const response = await fetch(url, { cache: isFresh ? 'reload' : 'default', signal: AbortSignal.any([signal, patience]) });
    if (!response.ok) return [];
    const answer = await response.json() as { streams?: unknown } | null;
    const streams: unknown[] = Array.isArray(answer?.streams) ? answer.streams : [];
    return streams.filter(isStream);
};

// Another link to the source that stopped. Null when the add-on has no other one than those that stopped. A torrent
// never stands in for a link, whatever name it has.
const findNewLink = (stopped: Stream, sources: Stream[], tried: string[] = []): Stream | null => {
    const links = sources.filter((source) => typeof source.url === 'string' && isTorrent(source) === isTorrent(stopped) &&
        isSameFilm(stopped, source) && canBeSamePicture(stopped, source));
    const found = findSameRelease(stopped, links);
    const key = found !== null ? getKey(found) : null;
    return found !== null && key !== null && found.url !== stopped.url && !tried.includes(key) ? found : null;
};

type Stopped = {
    // The link is old enough to have run out.
    canBeOld: boolean,
    // The sources that stopped before this one, since the person chose.
    tried: string[],
};

// The nearest picture under the one that stopped. A better one asks more of the connection, and that may be what is wrong.
const findLesser = (stopped: Stream, candidates: Stream[]): Stream | undefined => {
    const steps = candidates.map((candidate) => getStepsDown(stopped, candidate) ?? Infinity);
    const least = Math.min(...steps);
    return least === Infinity ? undefined : candidates[steps.indexOf(least)];
};

// One with the same picture, or the nearest under it.
const findNearest = (stopped: Stream, candidates: Stream[]): Stream | undefined =>
    candidates.find((candidate) => isAlike(stopped, candidate)) ?? findLesser(stopped, candidates);

// What goes on instead of a source that stopped: a new link to it when the old one can have run out, then the next
// source that is like it, then the nearest one with a lesser picture. The player says so when the picture is another.
const chooseNext = (stopped: Stream, sources: Stream[], { canBeOld, tried }: Stopped): Stream | null => {
    if (tried.length >= MOST_SOURCES - 1) return null;
    const candidates = listNextSources(stopped, sources, tried);
    return (canBeOld ? findNewLink(stopped, sources, tried) : null) ??
        findNearest(stopped, candidates) ??
        null;
};

// What can go on instead of the source that stopped, as far as the episode or the film counts. The whole answer is judged at once, because
// one file can show that the others are counted in another way.
const judgeNext = (stopped: Stream, sources: Stream[], video: Episode | null, videos: readonly Episode[], film: Film | null = null) => {
    const all = [stopped, ...sources];
    const verdicts = film !== null ? judgeFilm(all, film) : judge(all, video, videos);
    const getVerdict = (stream: Stream) => verdicts.get(stream) ?? FINE;
    const before = getVerdict(stopped);
    return {
        // Nothing that is known to be another episode, or to begin with one, unless the one that stopped was no better: the place
        // in it would be another.
        usable: sources.filter((source) => getVerdict(source).note === null || getVerdict(source).grade <= before.grade),
        // The right episode, when what stopped can be another one. It comes before all that is only like what stopped.
        right: before.grade >= DOUBTFUL ? sources.filter((source) => getVerdict(source).grade < DOUBTFUL) : [],
        // Whether the minute of the source that stopped is the same moment in the next one, or can be, and whether that one is the
        // right episode for sure.
        compare: (next: Stream) => {
            const verdict = getVerdict(next);
            return {
                keepsPlace: isSamePlace(before, verdict),
                isRight: verdicts.size > 0 && verdict.grade < DOUBTFUL && verdict.sure,
                offersPlace: before.grade < WRONG,
                // Without the titles nobody can say anything about it.
                isJudged: verdicts.size > 0,
                note: verdict.grade >= DOUBTFUL ? verdict.note : null,
            };
        },
    };
};

// The right episode is worth more than another one, whatever length or picture it has.
const chooseRight = (stopped: Stream, right: Stream[], { tried }: Pick<Stopped, 'tried'>): Stream | null => {
    if (tried.length >= MOST_SOURCES - 1) return null;
    const candidates = listNextSources(stopped, right, tried, true);
    return findNearest(stopped, candidates) ?? candidates[0] ?? null;
};

// The address of the player with another source of the same video.
const replaceStream = (pathname: string, segment: string): string => {
    return pathname.replace(/^\/player\/[^/]+/, () => `/player/${encodeURIComponent(segment)}`);
};

export { SHORT_PATIENCE, askForSources, chooseNext, chooseRight, findNewLink, judgeNext, replaceStream };
