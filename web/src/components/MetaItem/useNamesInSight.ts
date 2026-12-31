// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';

const NO_POINTER = '(hover: none)';

// All cards share one watch over the setting and the screen.
const listeners = new Set<() => void>();
let stop: (() => void) | null = null;

const watch = () => {
    const tell = () => listeners.forEach((listener) => listener());
    const page = new MutationObserver(tell);
    const pointer = window.matchMedia(NO_POINTER);
    page.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ui-names'] });
    pointer.addEventListener('change', tell);
    return () => {
        page.disconnect();
        pointer.removeEventListener('change', tell);
    };
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    stop ??= watch();
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
            stop?.();
            stop = null;
        }
    };
};

// The same rule as in the styles of the card.
const areInSight = () => document.documentElement.dataset.uiNames !== 'hover' || window.matchMedia(NO_POINTER).matches;

// The names stand under all cards: the setting says so, or a finger has nothing to point with.
const useNamesInSight = () => useSyncExternalStore(subscribe, areInSight, areInSight);

export default useNamesInSight;
