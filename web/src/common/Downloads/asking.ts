// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';
import { getDownloadsAccount, type DownloadedFilm } from './engine';

// What the add-ons are asked for right now. It is not in the list yet, and nobody wants it twice.
const asking = new Set<string>();
const listeners = new Set<() => void>();

const toKey = ({ id, videoId }: DownloadedFilm) => JSON.stringify([getDownloadsAccount(), id, videoId ?? id]);

const tell = () => listeners.forEach((listener) => listener());

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

// Null when somebody has asked for it already. What comes back ends the question.
export const startAsking = (film: DownloadedFilm): (() => void) | null => {
    const key = toKey(film);
    if (asking.has(key)) return null;
    asking.add(key);
    tell();
    return () => {
        asking.delete(key);
        tell();
    };
};

export const useIsAsked = (film: DownloadedFilm | null) => useSyncExternalStore(subscribe, () => film !== null && asking.has(toKey(film)));
