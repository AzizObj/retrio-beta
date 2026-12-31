// Copyright (C) 2026 The Noir Authors

import { useEffect, useState } from 'react';
import type { PlaybackClock } from './playbackClock';
import type { WatchSession } from './watchSession';

type Props = {
    session: WatchSession,
    // Another number for every time that the video is loaded.
    attempt: number,
    // The video loads, or stands still until more of it comes.
    isWaiting: boolean,
    isTorrent: boolean,
    // These change as long as the source gives anything.
    clock: PlaybackClock,
    downloaded: number | null,
};

// The next source gets ready from here on.
const QUIET = 8 * 1000;
const LINK_PATIENCE = 15 * 1000;
// It has to find people who have the film first.
const TORRENT_PATIENCE = 30 * 1000;

// Tells when a source is quiet for some seconds, and when it says nothing any more, so that nobody sits before a dark or
// frozen picture without a word. The player goes on trying, and both are over by themselves as soon as something comes.
const useSilentSource = ({ session, attempt, isWaiting, isTorrent, clock, downloaded }: Props) => {
    const [isQuiet, setIsQuiet] = useState(false);
    const [isSilent, setIsSilent] = useState(false);

    useEffect(() => {
        if (!isWaiting) return;
        let timeouts: ReturnType<typeof setTimeout>[] = [];
        const stop = () => {
            timeouts.forEach(clearTimeout);
            setIsQuiet(false);
            setIsSilent(false);
        };
        const reset = () => {
            stop();
            timeouts = [
                setTimeout(() => setIsQuiet(true), QUIET),
                setTimeout(() => setIsSilent(true), isTorrent ? TORRENT_PATIENCE : LINK_PATIENCE),
            ];
        };
        reset();
        const unsubscribe = clock.subscribe(reset);
        return () => {
            unsubscribe();
            stop();
        };
    }, [session, attempt, isWaiting, isTorrent, clock, downloaded]);

    return { isQuiet, isSilent };
};

export default useSilentSource;
