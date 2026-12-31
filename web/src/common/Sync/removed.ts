// Copyright (C) 2026 The Noir Authors

import { toKey, type Key } from './records';

// What somebody took away here since the last time that the other devices heard of it. Only this takes anything away
// there: a thing that is missing can also be one that this device had no room for.
export type Removed = Record<string, number>;

const REMOVED = 'sync-removed';
const CONFIG = 'sync';

const readRemoved = (): Removed => {
    try {
        const removed = JSON.parse(localStorage.getItem(REMOVED) ?? '{}');
        return typeof removed === 'object' && removed !== null ? removed : {};
    } catch (_e) {
        return {};
    }
};

const save = (removed: Removed) => {
    try {
        if (Object.keys(removed).length > 0) localStorage.setItem(REMOVED, JSON.stringify(removed));
        else localStorage.removeItem(REMOVED);
    } catch (error) {
        console.error('Sync', 'A removal was not kept', error);
    }
};

// Without other devices nobody has to hear of it.
const noteRemoved = (key: Key) => {
    if (localStorage.getItem(CONFIG) !== null) save({ ...readRemoved(), [toKey(...key)]: Date.now() });
};

// The others have these now. One that was noted meanwhile stays.
const forgetRemoved = (told: Removed) => {
    save(Object.fromEntries(Object.entries(readRemoved()).filter(([key, at]) => told[key] !== at)));
};

export { forgetRemoved, noteRemoved, readRemoved };
