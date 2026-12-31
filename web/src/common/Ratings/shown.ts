// Copyright (C) 2026 The Noir Authors

import { room } from '../People/room';

// The scores that the person chose to see, on this device, in the order of the page.
export const SOURCES = ['tomatoes', 'letterboxd', 'trakt'] as const;

export type Source = typeof SOURCES[number];

const STORAGE_KEY = 'mdblist-shown';

const listeners = new Set<() => void>();

// All of them until the person changes it. Anything else that is stored is left out.
export const cleanShown = (stored: unknown): Source[] => Array.isArray(stored) ?
    SOURCES.filter((source) => stored.includes(source))
    :
    [...SOURCES];

const read = () => {
    try {
        const stored = room.getItem(STORAGE_KEY);
        return cleanShown(stored === null ? null : JSON.parse(stored));
    } catch {
        return [...SOURCES];
    }
};

let shown = read();

export const getShown = () => shown;

export const subscribeToShown = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

// Saves first, so a full storage throws and the screen never shows a choice that would be lost.
export const setShown = (source: Source, on: boolean) => {
    const next = SOURCES.filter((name) => name === source ? on : shown.includes(name));
    room.setItem(STORAGE_KEY, JSON.stringify(next));
    shown = next;
    listeners.forEach((listener) => listener());
};
