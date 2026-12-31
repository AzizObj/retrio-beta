// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useRef, useState } from 'react';

// A jump that goes on this long without the time moving shows the loading ring.
const SEEK_WAIT = 600;

type Playback = {
    manifest: { name: string } | null,
    stream?: unknown,
    loaded?: boolean | null,
    buffering: boolean | null,
};

const RESTING = { seeking: false, stalled: false, lastSeekEnd: -Infinity };

// Whether the video waits, told apart from a short jump. The shell's player has one flag for its jumps and its waits for
// the network, and a short jump shows no ring.
const useSeekLoading = ({ active, on, off }: Shell, { manifest, stream, loaded, buffering }: Playback) => {
    const [seek, setSeek] = useState(RESTING);
    const [cacheBuffering, setCacheBuffering] = useState<boolean | null>(null);
    // What the player said last, for the events that come between two renders.
    const seeking = useRef(false);
    const time = useRef<number | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    const forget = useCallback(() => {
        clearTimeout(timer.current);
        seeking.current = false;
        time.current = null;
        setSeek(RESTING);
        setCacheBuffering(null);
    }, []);

    // The player doesn't always say that a jump or a wait is over when the video itself is.
    useEffect(() => forget(), [stream, forget]);
    useEffect(() => {
        if (!loaded) forget();
    }, [loaded, forget]);

    useEffect(() => {
        if (!active) return;

        const wait = () => {
            clearTimeout(timer.current);
            setSeek((seek) => seek.stalled ? { ...seek, stalled: false } : seek);
            timer.current = setTimeout(() => setSeek((seek) => seek.seeking ? { ...seek, stalled: true } : seek), SEEK_WAIT);
        };
        // The video reports its time only once a second, so the time comes from the player itself.
        const onProp = ({ name, data }: { name: string, data: unknown }) => {
            if (name === 'seeking' && seeking.current !== (data === true)) {
                seeking.current = data === true;
                if (seeking.current) {
                    setSeek((seek) => ({ ...seek, seeking: true }));
                    wait();
                } else {
                    clearTimeout(timer.current);
                    setSeek({ seeking: false, stalled: false, lastSeekEnd: performance.now() });
                }
            } else if (name === 'time-pos' && typeof data === 'number' && Number.isFinite(data) && data !== time.current) {
                time.current = data;
                if (seeking.current) wait();
            } else if (name === 'paused-for-cache') {
                setCacheBuffering(typeof data === 'boolean' ? data : null);
            }
        };
        on('mpv-prop-change', onProp);
        return () => {
            off('mpv-prop-change', onProp);
            clearTimeout(timer.current);
        };
    }, [active, on, off]);

    const shellVideo = active && manifest?.name.startsWith('ShellVideo') === true;
    const jumping = shellVideo && seek.seeking;
    // During a jump the video's own flag only says that it jumps. A wait for the network still counts.
    const cacheWaiting = shellVideo ? cacheBuffering ?? (jumping ? false : buffering) : buffering;
    const videoLoading = !loaded || cacheWaiting === true || (jumping && seek.stalled);
    return { videoLoading, seeking: jumping, lastSeekEnd: shellVideo ? seek.lastSeekEnd : -Infinity };
};

export default useSeekLoading;
