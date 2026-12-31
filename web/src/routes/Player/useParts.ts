// Copyright (C) 2026 The Noir Authors

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePlatform } from 'stremio/common';
import { type PartsAnswer, readParts } from './parts';

type Episode = {
    show: string,
    videoId: string,
    seriesInfo: SeriesInfo | null,
};

type VideoState = {
    stream: unknown,
    duration: number | null,
};

// Never the same twice, also when the player was closed in between: the answer about a video before can come late.
let playbacks = 0;

// The parts of the video that a person may want to skip, as the desktop app finds them.
const useParts = ({ show, videoId, seriesInfo }: Episode, { stream, duration }: VideoState) => {
    const { shell } = usePlatform();
    const available = shell.active && shell.capabilities.introFinder;
    const [answer, setAnswer] = useState<PartsAnswer & { stream: unknown, videoId: string } | null>(null);
    const asked = useRef<{ playback: number, stream: unknown, videoId: string } | null>(null);
    const season = seriesInfo?.season ?? null;
    // Only then the player has this video, and not the one before.
    const opened = stream !== null && duration !== null;

    useEffect(() => {
        if (!available) return;

        const onAnswer = (answer: PartsAnswer) => {
            if (answer.playback === asked.current?.playback) setAnswer({ ...answer, ...asked.current });
        };
        shell.on('intro-state', onAnswer);
        return () => shell.off('intro-state', onAnswer);
    }, [available, shell.on, shell.off]);

    useEffect(() => {
        if (!available || !opened || !show || !videoId) return;

        asked.current = { playback: ++playbacks, stream, videoId };
        // Without a season only the names in the video can tell something.
        shell.send('mpv-find-intro', { playback: playbacks, show, season: season === null ? '' : String(season), episode: videoId });
        return () => { asked.current = null; };
    }, [available, opened, stream, show, season, videoId, shell.send]);

    // Another source of the same episode can have its parts somewhere else.
    const current = answer !== null && answer.stream === stream && answer.videoId === videoId ? answer : null;
    return useMemo(() => readParts(current, duration, season !== null), [current, duration, season]);
};

export default useParts;
