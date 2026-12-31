// Copyright (C) 2026 The Noir Authors

import { room } from '../People/room';

// What the player does by itself, and whether it does before the person chooses anything on this device.
const AT_FIRST = { subtitleSync: true, seekPictures: true, autoSkip: false };

export type Extra = keyof typeof AT_FIRST;

export const EXTRAS = Object.keys(AT_FIRST) as Extra[];

// The names of those that the person changed. The first ones could only be turned off, and so the entry got its name.
const STORAGE_KEY = 'player-extras-off';

const listeners = new Set<() => void>();

// Anything else that is stored is left out.
export const cleanExtras = (stored: unknown): Extra[] => Array.isArray(stored) ? EXTRAS.filter((extra) => stored.includes(extra)) : [];

const read = () => {
    try {
        return cleanExtras(JSON.parse(room.getItem(STORAGE_KEY) ?? '[]'));
    } catch {
        return [];
    }
};

let changed = read();

export const isExtraOn = (extra: Extra) => changed.includes(extra) !== AT_FIRST[extra];

export const subscribeToExtras = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

// Saves first, so a full storage throws and the screen never shows a choice that would be lost.
export const setExtra = (extra: Extra, on: boolean) => {
    const next = EXTRAS.filter((name) => name === extra ? on !== AT_FIRST[extra] : changed.includes(name));
    room.setItem(STORAGE_KEY, JSON.stringify(next));
    changed = next;
    listeners.forEach((listener) => listener());
};
