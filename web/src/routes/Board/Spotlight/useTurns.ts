// Copyright (C) 2026 The Noir Authors

import { useEffect, useState } from 'react';
import { isWindowInUse, watchWindowInUse } from 'stremio/App/SceneBackdrop/windowInUse';

// Long enough to read about a title.
export const TURN = 9000;

const isStill = () => document.documentElement.dataset.uiMotion === 'off' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Which of them is shown. The next one comes by itself while it runs and the person is in this window. It is known by its key,
// so the one on the screen stays when the list around it changes.
const useTurns = (keys: string[], running: boolean) => {
    const [key, setKey] = useState<string | null>(null);
    const place = keys.indexOf(key ?? '');
    if (place === -1 && keys.length > 0) setKey(keys[0]);
    const index = Math.max(0, place);
    const next = keys[(index + 1) % keys.length];

    useEffect(() => {
        if (!running || next === undefined || next === key) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const wait = () => {
            clearTimeout(timer);
            if (isWindowInUse() && !isStill()) timer = setTimeout(() => setKey(next), TURN);
        };
        wait();
        const stop = watchWindowInUse(wait);
        return () => {
            clearTimeout(timer);
            stop();
        };
    }, [running, key, next]);

    return { index, show: setKey };
};

export default useTurns;
