// Copyright (C) 2026 The Noir Authors

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import useEngine from '../Films/useEngine';
import { askAccount, checkAccount, fetchAccountRatings, getAccount, subscribeToAccount } from './account';
import { keep, readCached } from './cache';
import { getKeyState, refuseKey, subscribeToKey } from './key';
import { fetchRatings, isMdblistError } from './mdblist';
import { hasRatings, isImdbId, type Kind, type Ratings } from './parse';
import { getShown, subscribeToShown, type Source } from './shown';

const SECOND = 1000;
// When MDBList says to wait and not for how long.
const PAUSE = 5 * 60 * SECOND;

const NONE: Source[] = [];

// How the app gets the scores: with the account that the person connected, with a key that they pasted, or with the one of the app.
type Way = {
    ask: (kind: Kind, imdbId: string) => Promise<Ratings | null>,
    // MDBList does not take it anymore.
    onRefused: () => void,
};

// The engine takes the account, and the key of the app where there is none.
const ENGINE: Way = { ask: fetchAccountRatings, onRefused: () => void askAccount() };
const SHARED: Way = { ...ENGINE };

// One request for a title, however many places show it at once.
const pending = new Map<string, Promise<Ratings | null | undefined>>();
// MDBList counts for each way on its own.
const pausedUntil = new Map<Way, number>();

// Undefined when there is no answer for now: a refused way, a pause, or no network.
const requestRatings = (way: Way, kind: Kind, imdbId: string) => {
    const cached = readCached(imdbId);
    if (cached !== undefined) return Promise.resolve(cached);
    if (Date.now() < (pausedUntil.get(way) ?? 0)) return Promise.resolve(undefined);

    const asked = pending.get(imdbId) ?? way.ask(kind, imdbId).then(
        (ratings) => {
            const found = ratings !== null && hasRatings(ratings) ? ratings : null;
            keep(imdbId, found);
            return found;
        },
        (error) => {
            if (isMdblistError(error) && error.failure === 'key') way.onRefused();
            if (isMdblistError(error) && error.failure === 'limit') pausedUntil.set(way, Date.now() + (error.retryAfter !== null ? error.retryAfter * SECOND : PAUSE));
            return undefined;
        },
    ).finally(() => pending.delete(imdbId));
    pending.set(imdbId, asked);
    return asked;
};

export const useRatingsKey = () => useSyncExternalStore(subscribeToKey, getKeyState);

// Null while there is none that works.
export const useWay = (): Way | null => {
    const base = useEngine()?.base;
    useEffect(() => {
        if (base !== undefined) checkAccount(base);
    }, [base]);

    const account = useSyncExternalStore(subscribeToAccount, getAccount);
    const isConnected = account?.state === 'on';
    const isShared = account?.shared === true;
    const { key, refused } = useRatingsKey();
    return useMemo(() => {
        if (isConnected) return ENGINE;
        if (key !== null && !refused) return { ask: (kind, imdbId) => fetchRatings(key, kind, imdbId), onRefused: () => refuseKey(key) };
        return isShared ? SHARED : null;
    }, [isConnected, isShared, key, refused]);
};

// The scores that the page shows: none without a way to get them.
export const useShownRatings = () => {
    const way = useWay();
    const shown = useSyncExternalStore(subscribeToShown, getShown);
    return way !== null ? shown : NONE;
};

// The scores of a title, or null while there are none to show. IMDb is always one of them.
const useRatings = (imdbId: string | null, kind: Kind | null): Ratings | null => {
    const way = useWay();
    const id = way !== null && kind !== null && isImdbId(imdbId) ? imdbId : null;
    const [answer, setAnswer] = useState<{ id: string, ratings: Ratings | null } | null>(null);

    useEffect(() => {
        if (way === null || kind === null || id === null) return;

        let current = true;
        requestRatings(way, kind, id).then((ratings) => {
            if (current) setAnswer({ id, ratings: ratings ?? null });
        });
        return () => {
            current = false;
        };
    }, [way, kind, id]);

    if (id === null) return null;
    // A cached title shows at once, with no flash of the page without it.
    return answer?.id === id ? answer.ratings : readCached(id) ?? null;
};

export default useRatings;
