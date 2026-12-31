// Copyright (C) 2026 The Noir Authors

import { useEffect, useRef, useState } from 'react';

// How long a label takes to fade over, as in Deck.less, and a little more.
const TURN = 170;

// Going down the list quickly, every label that comes is whole before the next one takes its place, so nothing flickers.
const useTurn = (addon: Addon | null) => {
    const [shown, setShown] = useState(addon);
    const [last, setLast] = useState<Addon | null>(null);
    const turnedAt = useRef(-TURN);
    const isSame = shown?.transportUrl === addon?.transportUrl;
    const latest = useRef({ shown, addon });
    latest.current = { shown, addon };

    useEffect(() => {
        if (isSame) return;
        const timer = setTimeout(() => {
            turnedAt.current = performance.now();
            setLast(latest.current.shown);
            setShown(latest.current.addon);
        }, Math.max(0, turnedAt.current + TURN - performance.now()));
        return () => clearTimeout(timer);
    }, [isSame, addon?.transportUrl]);

    useEffect(() => {
        if (last === null) return;
        const timer = setTimeout(() => setLast(null), TURN);
        return () => clearTimeout(timer);
    }, [last]);

    // The same one can change where it stands: it was installed, for one.
    return { shown: isSame ? addon : shown, last };
};

export default useTurn;
