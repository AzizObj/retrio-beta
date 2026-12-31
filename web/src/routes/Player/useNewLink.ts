// Copyright (C) 2026 The Noir Authors

import { useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useProfile } from 'stremio/common';
import { getPlaces, isTrusted } from 'stremio/common/WatchProgress';
import { useCore } from 'stremio/core';
import { markBroken } from '../Details/Streams/brokenSources';
import { getStart, getTried, rememberStart, rememberTried } from '../Details/Streams/openedSource';
import { getQuality } from '../Details/Streams/quality';
import type { Note } from '../Details/Streams/rightEpisode';
import type { Film } from '../Details/Streams/rightFilm';
import type { Titled } from 'stremio/common/Films/episodeTitles';
import { SHORT_PATIENCE, askForSources, chooseNext, chooseRight, findNewLink, judgeNext, replaceStream } from './newLink';
import { getKey, getStepsDown } from './nextSource';
import type { WatchSession } from './watchSession';

type Props = {
    session: WatchSession,
    selected: Player['selected'],
    titleId: string | undefined,
    videoId: string | undefined,
    // All the episodes of the series, with the titles that files have.
    episodes: Titled[],
    // Null for an episode.
    film: Film | null,
    isTorrent: boolean,
    isLive: boolean,
};

// What goes on instead of the source that stopped.
type Next = {
    stream: Stream,
    // A new link to the same source changes nothing for the person, and another source is worth a word.
    isOtherSource: boolean,
    // The source that stopped can be another episode and this one is the right one, so its minute says nothing here.
    beginsAgain: boolean,
    // It is the right episode for sure.
    isRight: boolean,
    // The minute of the one before can still be the right one.
    offersPlace: boolean,
    // What is wrong with it, when it can be another episode too.
    note: Note | null,
    // All that stopped or did not open since the person chose.
    tried: string[],
};

const NO_SOURCES: Stream[] = [];

// Some links work only for a few hours, but none runs out this soon.
const OLD = 10 * 60 * 1000;

// Somebody took this source by hand, or it was the right one before.
const isTaken = (titleId: string | undefined, videoId: string | undefined, link: string, isFilm: boolean): boolean =>
    getStart(videoId, link)?.isChecked ?? (titleId && videoId ? isTrusted(getPlaces(titleId)[videoId], isFilm) : false);

// Goes on with a new link when an old one ran out, and with the next source like it when the source itself is gone. It
// tells whether there was one.
const useNewLink = ({ session, selected, titleId, videoId, episodes, film, isTorrent, isLive }: Props) => {
    const core = useCore();
    const { addons } = useProfile();
    const navigate = useNavigate();
    const { pathname, search, state } = useLocation();
    const isNewLink = state?.isNewLink === true;
    const tried = useMemo(() => isNewLink ? getTried(videoId) : [], [isNewLink, videoId, pathname]);

    // Nobody knows how old a link is that was saved with its place.
    const givenAt = useMemo(() => {
        const saved = titleId && videoId ? getPlaces(titleId)[videoId] : undefined;
        return isNewLink || saved?.link !== `#${pathname}` ? Date.now() : 0;
    }, [titleId, videoId, pathname, isNewLink]);

    const ask = useCallback(async (signal: AbortSignal, longest?: number): Promise<Stream[]> => {
        const request = selected?.streamRequest;
        // Nobody asks an add-on that the person has removed.
        const canAsk = !isLive && navigator.onLine && addons.some(({ transportUrl }) => transportUrl === request?.base);
        return canAsk && request ? askForSources(request, Date.now() - givenAt >= OLD, signal, longest) : NO_SOURCES;
    }, [selected, isLive, addons, givenAt]);

    // Somebody sits before a picture that stands still, so this answer has to come soon.
    const askSources = useCallback((signal: AbortSignal) => ask(signal, SHORT_PATIENCE), [ask]);

    const choose = useCallback((all: Stream[], failed: string[]): Next | null => {
        if (!selected) return null;
        const episode = episodes.find(({ id }) => id === videoId) ?? null;
        const { usable, right, compare } = judgeNext(selected.stream, all, episode, episodes, film);
        const canBeOld = Date.now() - givenAt >= OLD;
        const used = [...tried, ...failed];
        const stoppedNow = { canBeOld, tried: used };
        // Whoever took a doubtful one by hand wants that one, so the next is the same episode as far as anybody can tell.
        const isWanted = isTaken(titleId, videoId, `#${pathname}`, film !== null);
        const best = isWanted ?
            chooseNext(selected.stream, usable.filter((source) => compare(source).keepsPlace), stoppedNow)
            :
            chooseRight(selected.stream, right, stoppedNow);
        const stream = best ?? chooseNext(selected.stream, usable, stoppedNow);
        if (stream === null) return null;
        const stopped = getKey(selected.stream);
        const { keepsPlace, isRight, offersPlace, isJudged, note } = compare(stream);
        return {
            stream,
            isOtherSource: !keepsPlace || !canBeOld || findNewLink(selected.stream, usable, used) !== stream,
            beginsAgain: !keepsPlace,
            isRight,
            offersPlace,
            note: isWanted ? null : isJudged ? note : getStart(videoId, `#${pathname}`)?.note ?? null,
            tried: stopped !== null ? [...used, stopped] : used,
        };
    }, [selected, givenAt, tried, titleId, videoId, pathname, episodes, film]);

    const goOn = useCallback(async ({ stream, isOtherSource, beginsAgain, isRight, offersPlace, note, tried }: Next, signal: AbortSignal): Promise<boolean> => {
        const segment = await core.transport.encodeStream(stream);
        if (signal.aborted || !selected || segment === null) return false;
        if (isOtherSource) markBroken(selected.stream);
        const nextPath = replaceStream(pathname, segment);
        if (titleId && videoId) {
            const before = getStart(videoId, `#${pathname}`);
            rememberStart(videoId, {
                // A new link to the same source is still the one that somebody has looked at.
                isChecked: isOtherSource ? isRight : isTaken(titleId, videoId, `#${pathname}`, film !== null),
                // The first source can still be the one that has the saved place.
                leaves: beginsAgain ? { link: getPlaces(titleId)[videoId]?.link ?? null } : before?.leaves ?? null,
                offersPlace: beginsAgain ? offersPlace : before?.offersPlace === true,
                // Whoever saw the first one can have read it already.
                note: before?.note && session.hasPlayed() ? null : note,
            }, `#${nextPath}`);
        }
        if (videoId) rememberTried(videoId, tried);
        const lesserQuality = getStepsDown(selected.stream, stream) !== null ? getQuality(stream) : null;
        navigate({ pathname: nextPath, search }, { replace: true, state: { isNewLink: true, isOtherSource, beginsAgain, lesserQuality, time: beginsAgain ? 0 : session.getTime() } });
        return true;
    }, [core.transport, navigate, session, selected, titleId, videoId, pathname, search, film]);

    // A torrent has no link that runs out.
    const renewLink = useCallback(async (signal: AbortSignal): Promise<boolean> => {
        if (isTorrent) return false;
        const next = choose(await ask(signal), []);
        return next !== null && goOn(next, signal);
    }, [isTorrent, ask, choose, goOn]);

    return { renewLink, askSources, choose, goOn };
};

export type { Next };
export default useNewLink;
