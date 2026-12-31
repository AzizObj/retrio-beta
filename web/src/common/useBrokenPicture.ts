// Copyright (C) 2026 The Noir Authors

import { useEffect, useSyncExternalStore } from 'react';

// Every address is tried once. The ones that gave no picture stay false.
const tried = new Map<string, boolean>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const isBroken = (url: string | null) => url !== null && tried.get(url) === false;

// Whether a picture on the web cannot be had, so every place that shows it takes another one.
const useBrokenPicture = (url: string | null) => {
    const broken = useSyncExternalStore(subscribe, () => isBroken(url));

    useEffect(() => {
        if (url === null || tried.has(url)) return;

        tried.set(url, true);
        const image = new Image();
        image.onerror = () => {
            tried.set(url, false);
            listeners.forEach((listener) => listener());
        };
        image.src = url;
    }, [url]);

    return broken;
};

export default useBrokenPicture;
