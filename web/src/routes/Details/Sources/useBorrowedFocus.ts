// Copyright (C) 2026 The Noir Authors

import { type RefObject, useLayoutEffect, useState } from 'react';

const focusChosen = (list: HTMLElement, chosenClass: string) => {
    const first = list.getElementsByClassName(chosenClass)[0] ?? list.querySelector('[tabindex="0"]');
    if (first instanceof HTMLElement) first.focus({ focusVisible: true });
};

// Whoever opens a list with the keyboard or a remote goes on in it, and is back at its key when it closes. A mouse leaves
// no focus behind, so for it nothing moves.
const useBorrowedFocus = (listRef: RefObject<HTMLElement>, isAsked: boolean, chosenClass: string) => {
    // The list hides its key where it lies over it, and a hidden key loses the focus. So it is read before that.
    const [opener] = useState(() => document.activeElement);

    useLayoutEffect(() => {
        const list = listRef.current;
        if (!isAsked || list === null || !(opener instanceof HTMLElement) || opener === document.body) return;

        focusChosen(list, chosenClass);

        return () => {
            if (!list.contains(document.activeElement)) return;
            // The key can be hidden under the list until the page is drawn without it.
            requestAnimationFrame(() => {
                if (opener.isConnected) opener.focus({ focusVisible: true });
            });
        };
    }, []);

    // A row can leave the list while somebody stands on it: more sources come, and then it can be another episode.
    const isInside = listRef.current !== null && listRef.current.contains(document.activeElement);
    useLayoutEffect(() => {
        if (isInside && listRef.current !== null && document.activeElement === document.body) focusChosen(listRef.current, chosenClass);
    });
};

export default useBorrowedFocus;
