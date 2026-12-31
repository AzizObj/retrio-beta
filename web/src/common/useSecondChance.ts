// Copyright (C) 2026 The Noir Authors

import { useEffect, useRef } from 'react';
import { useRouteActive } from './useRouteFocused';

// How long a page waits before it asks once more, and once more. After that it asks as often as the last time.
const PAUSES = [8, 30, 90].map((seconds) => seconds * 1000);
const getPause = (times: number) => PAUSES[Math.min(times, PAUSES.length - 1)];

// What could not be had is asked for again when the internet is back, and when the person comes back to its page. A page that
// stands there without it (`byItself`) also asks from time to time.
const useSecondChance = (hasFailed: boolean, tryAgain: () => void, byItself = false) => {
    const active = useRouteActive();
    const wasAway = useRef(false);
    const times = useRef(0);
    const again = useRef(tryAgain);
    again.current = tryAgain;

    useEffect(() => {
        if (!active) {
            wasAway.current = true;
            return;
        }
        const cameBack = wasAway.current;
        wasAway.current = false;
        if (cameBack) times.current = 0;
        if (!hasFailed) return;
        if (cameBack) again.current();
        const onOnline = () => again.current();
        window.addEventListener('online', onOnline);
        let timer: ReturnType<typeof setTimeout> | undefined;
        const ask = () => {
            again.current();
            // When only a part of the page is without an answer, it can fail again without a moment in between.
            timer = setTimeout(() => {
                times.current++;
                ask();
            }, getPause(times.current));
        };
        if (byItself) timer = setTimeout(ask, getPause(times.current++));
        return () => {
            window.removeEventListener('online', onOnline);
            clearTimeout(timer);
        };
    }, [active, hasFailed, byItself]);
};

export default useSecondChance;
