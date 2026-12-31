// Copyright (C) 2026 The Noir Authors

import { useEffect, useRef, useState } from 'react';
import { usePlatform } from 'stremio/common/Platform';
import prepareFilm, { getFilmAddress } from 'stremio/common/prepareFilm';
import { getKey } from './nextSource';
import type { Next } from './useNewLink';
import type { WatchSession } from './watchSession';

type Props = {
    session: WatchSession,
    // The source gives nothing for some seconds, and then for so long that nobody waits any more.
    isQuiet: boolean,
    isSilent: boolean,
    // The film should run: nobody paused it, and nothing else is wrong.
    canSwitch: boolean,
    askSources: (signal: AbortSignal) => Promise<Stream[]>,
    choose: (sources: Stream[], failed: string[]) => Next | null,
    goOn: (next: Next, signal: AbortSignal) => Promise<boolean>,
};

// A source that opens at all does it in this time. A slower one gets its chance when there is none better.
const OPENING = 4 * 1000;

// Whether the film of a source opens. The shell keeps it ready until the signal, so it starts at once after that.
const opens = (shell: Shell, stream: Stream, time: number, signal: AbortSignal) => new Promise<boolean>((resolve) => {
    const address = getFilmAddress(stream);
    if (!shell.active || address === null) return resolve(true);
    const giveUp = () => {
        signal.removeEventListener('abort', giveUp);
        clearTimeout(timeout);
        stop();
        resolve(false);
    };
    const timeout = setTimeout(giveUp, OPENING);
    const stop = prepareFilm(shell, address, time, (size) => {
        if (size === null) return giveUp();
        clearTimeout(timeout);
        resolve(true);
    });
    signal.addEventListener('abort', giveUp, { once: true });
});

// Goes on with the next source by itself when one says nothing any more. The next one is found, and opened, while the
// first still has its last seconds, so the person waits once and not twice. True when there is nowhere to go.
const useSilentSwitch = ({ session, isQuiet, isSilent, canSwitch, ...ways }: Props): boolean => {
    const { shell } = usePlatform();
    const [isAlone, setIsAlone] = useState(false);
    // The window makes another shell of it whenever it changes its size, and no search starts again for that.
    const latest = useRef({ ...ways, shell });
    latest.current = { ...ways, shell };
    const search = useRef<{ next: Promise<Next | null>, signal: AbortSignal } | null>(null);
    const isLooking = isQuiet && canSwitch;

    useEffect(() => {
        if (!isLooking) return;
        const controller = new AbortController();
        const { signal } = controller;
        const find = async () => {
            const { askSources, choose, shell } = latest.current;
            const sources = await askSources(signal);
            const failed: string[] = [];
            const first = choose(sources, failed);
            for (let next = first; next !== null && !signal.aborted; next = choose(sources, failed)) {
                if (await opens(shell, next.stream, next.beginsAgain ? 0 : session.getTime(), signal)) return next;
                failed.push(getKey(next.stream)!);
            }
            return first;
        };
        search.current = { next: find().catch(() => null), signal };
        return () => {
            controller.abort();
            search.current = null;
            setIsAlone(false);
        };
    }, [isLooking, session]);

    useEffect(() => {
        if (!isSilent || !isLooking || search.current === null) return;
        const { next, signal } = search.current;
        next
            .then((found) => found !== null && !signal.aborted && latest.current.goOn(found, signal))
            .catch(() => false)
            .then((isGone) => {
                if (!isGone && !signal.aborted) setIsAlone(true);
            });
    }, [isSilent, isLooking, session]);

    return isAlone || !canSwitch;
};

export default useSilentSwitch;
