// Copyright (C) 2026 The Noir Authors

import { type RefObject, useCallback, useLayoutEffect, useRef } from 'react';

const MOTION = { duration: 420, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' };

const prefersStill = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// The element grows to its new height instead of jumping there. Only for the changes that go through the result.
const useSmoothHeight = (ref: RefObject<HTMLElement | null>) => {
    const heightRef = useRef<number | null>(null);

    useLayoutEffect(() => {
        const before = heightRef.current;
        heightRef.current = null;
        if (ref.current !== null && before !== null && before !== ref.current.offsetHeight && !prefersStill()) {
            ref.current.animate([{ height: `${before}px` }, { height: `${ref.current.offsetHeight}px` }], MOTION);
        }
    });

    return useCallback((change: () => void) => {
        heightRef.current = ref.current?.offsetHeight ?? null;
        change();
    }, [ref]);
};

export default useSmoothHeight;
