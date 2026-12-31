// Copyright (C) 2026 The Noir Authors

import { useCallback, useLayoutEffect, useRef } from 'react';

const RAIL = '[data-rail]';

// A page that is covered by another one loses its focus. It is given back when the page is seen again, so the keyboard
// and the gamepad go on from the same card. The rail at the side does this for itself, over all the pages.
const useKeptFocus = (active: boolean) => {
    const page = useRef<HTMLDivElement>(null);
    const kept = useRef<HTMLElement | null>(null);

    // A click of the mouse shows no focus, so there is none to give back. A window over the page keeps its own.
    const onFocus = useCallback(({ target, currentTarget }: React.FocusEvent<HTMLElement>) => {
        const isKept = currentTarget.contains(target) && target.matches(':focus-visible') && target.closest(RAIL) === null;
        kept.current = isKept ? target : null;
    }, []);

    // On a page that is still seen, the person left the card.
    const onBlur = useCallback(({ currentTarget }: React.FocusEvent<HTMLElement>) => {
        if (currentTarget.checkVisibility()) kept.current = null;
    }, []);

    useLayoutEffect(() => {
        const element = kept.current;
        if (!active || page.current === null || element === null) return;
        if (page.current.contains(element) && !page.current.contains(document.activeElement)) {
            element.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
        }
    }, [active]);

    return { ref: page, onFocus, onBlur };
};

export default useKeptFocus;
