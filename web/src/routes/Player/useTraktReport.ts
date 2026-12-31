// Copyright (C) 2026 The Noir Authors

import type { PlaybackClock } from './playbackClock';
import type { WatchSession } from './watchSession';
import { useEffect, useMemo, useRef } from 'react';
import { useLiveRef, useProfile } from 'stremio/common';
import { createReport, isTraktAuthenticated, tellTrakt, useTraktPerson, type Title } from 'stremio/common/Trakt';

type Props = {
    clock: PlaybackClock,
    player: Player,
    session: WatchSession,
    videoState: { paused: boolean | null, duration: number | null },
    // A channel is on no list.
    live: boolean,
};

const IMDB = /^tt\d+$/;

// Trakt knows titles by their number at IMDb, and nothing else that an add-on makes up.
export const getTitle = ({ selected, metaItem }: Player): Title | null => {
    if (metaItem?.type !== 'Ready' || selected?.streamRequest === null || selected === null) return null;
    const { id, type, name, releaseInfo, videos } = metaItem.content;
    if (!IMDB.test(id) || type !== 'movie' && type !== 'series') return null;

    const year = Number(releaseInfo?.match(/\d{4}/)?.[0]);
    const title = { imdb: id, name, ...(year > 0 ? { year } : {}) };
    if (type === 'movie') return { type, ...title };

    const video = videos.find((video) => video.id === selected.streamRequest?.path.id);
    return typeof video?.season === 'number' && typeof video.episode === 'number' && video.episode > 0 ?
        { type, ...title, season: video.season, number: video.episode }
        :
        null;
};

// Tells the engine what plays, and it tells Trakt if the person connected their account.
const useTraktReport = ({ clock, player, session, videoState, live }: Props) => {
    const { paused } = videoState;
    const state = useLiveRef(videoState);
    const person = useTraktPerson();
    // The servers of Stremio tell it already. Both together would write everything down twice.
    const isTold = isTraktAuthenticated(useProfile());
    // The page of the title comes again and again, and says the same.
    const title = JSON.stringify(live || isTold ? null : getTitle(player));
    const isLeaving = useRef(false);

    const report = useMemo(() => {
        const known: Title | null = JSON.parse(title);
        return known === null ? null : createReport(known, (watch) => tellTrakt(person, watch, isLeaving.current));
    }, [title, person]);

    // Another source goes on with the same title, and this is no end of it. In an effect: when the title changes, the one
    // before it still has to be asked how it ended.
    const current = useRef(session);
    useEffect(() => {
        current.current = session;
    }, [session]);

    useEffect(() => {
        if (report === null) return;
        const tick = () => {
            const time = clock.time();
            // The video before this one plays on for a moment, and a source can be nothing but a notice.
            if (typeof time === 'number' && current.current.hasPlayed()) report.tick(time, state.current.duration, state.current.paused === true);
        };
        const stop = () => report.stop(current.current.isDone());
        const leave = () => {
            isLeaving.current = true;
            stop();
        };
        const unsubscribe = clock.subscribeTime(tick);
        window.addEventListener('pagehide', leave);
        return () => {
            unsubscribe();
            window.removeEventListener('pagehide', leave);
            stop();
        };
    }, [report]);

    useEffect(() => {
        if (paused) report?.pause();
    }, [paused, report]);
};

export default useTraktReport;
