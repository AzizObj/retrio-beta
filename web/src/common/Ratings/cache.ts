// Copyright (C) 2026 The Noir Authors

import { room } from '../People/room';
import type { Ratings } from './parse';

const HOUR = 60 * 60 * 1000;
// MDBList lets one person keep its answers for up to 7 days. Scores move slowly, and a title seen again
// in these days costs none of the daily requests.
const KEPT = 72 * HOUR;
// A title that MDBList does not know yet may be added soon.
const KEPT_WHEN_MISSING = 24 * HOUR;
const MOST = 500;

const STORAGE_KEY = 'mdblist-ratings';

type Entry = { at: number, ratings: Ratings | null };
type Entries = Record<string, Entry>;

const load = (): Entries => {
    try {
        const stored = JSON.parse(room.getItem(STORAGE_KEY) ?? '{}');
        return typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? stored : {};
    } catch {
        return {};
    }
};

let entries: Entries | null = null;

const isFresh = ({ at, ratings }: Entry, now: number) => {
    // From before the score of IMDb came with the others.
    if (ratings?.imdb === undefined && ratings !== null) return false;
    const age = now - at;
    return age >= 0 && age < (ratings === null ? KEPT_WHEN_MISSING : KEPT);
};

// Undefined when the title has to be asked for. Null when MDBList has no scores for it.
export const readCached = (imdbId: string, now = Date.now()): Ratings | null | undefined => {
    entries ??= load();
    const entry = entries[imdbId];
    return entry !== undefined && typeof entry.at === 'number' && isFresh(entry, now) ? entry.ratings : undefined;
};

export const keep = (imdbId: string, ratings: Ratings | null, now = Date.now()) => {
    entries ??= load();
    const kept = Object.entries({ ...entries, [imdbId]: { at: now, ratings } })
        .filter(([, entry]) => typeof entry?.at === 'number' && isFresh(entry, now))
        .sort(([, a], [, b]) => b.at - a.at)
        .slice(0, MOST);
    entries = Object.fromEntries(kept);
    try {
        room.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch (error) {
        // A full storage only costs a request the next time.
        console.error('Ratings', 'Failed to keep the ratings', error);
    }
};

export const forget = () => {
    entries = {};
    room.removeItem(STORAGE_KEY);
};
