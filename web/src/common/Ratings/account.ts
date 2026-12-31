// Copyright (C) 2026 The Noir Authors

import type { Account as Connected, Question } from '../Account';
import { getEngine } from '../Films/engine';
import { fail, read } from './mdblist';
import { parseRatings, type Kind, type Ratings } from './parse';

// Everybody connects their own free account, for the whole device, like the key that some people paste instead. A version
// for the first people has a key of its own in the engine, and gives scores without any of that: it is shared.
export type Account = Connected & { shared?: boolean };

const TIMEOUT = 25 * 1000;

const listeners = new Set<() => void>();
let account: Account | null = null;
let asked = 0;

export const getAccount = () => account;

export const subscribeToAccount = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

// Null when nobody answers, and with an engine that has no number of the app at MDBList.
export const askAccount = async (what: Question = ''): Promise<Account | null> => {
    const base = getEngine()?.base;
    if (base === undefined) return null;
    const question = ++asked;
    try {
        const response = await fetch(new URL(`/ratings${what === '' ? '/account' : what}`, base).href, {
            method: what === '' ? 'GET' : 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(TIMEOUT),
        });
        if (!response.ok) return null;
        const answer: Account = await response.json();
        // An answer counts only when nobody asked anything after it.
        if (question === asked && JSON.stringify(answer) !== JSON.stringify(account)) {
            account = answer;
            listeners.forEach((listener) => listener());
        }
        return answer;
    } catch {
        return null;
    }
};

// Once for every engine: the pages with scores want to know it, and Settings asks for itself.
let checked: string | null = null;

export const checkAccount = async (base: string) => {
    if (checked === base) return;
    checked = base;
    if (await askAccount() === null) checked = null;
};

const askEngine = (path: string) => {
    const base = getEngine()?.base;
    // Null would mean that MDBList does not know the title, and that is kept for a day.
    return base === undefined ? Promise.reject(fail('network')) : read(new URL(`/ratings/${path}`, base), TIMEOUT);
};

export const fetchAccountRatings = async (kind: Kind, imdbId: string): Promise<Ratings | null> => {
    const answer = await askEngine(`${kind}/${imdbId}`);
    return answer === null ? null : parseRatings(answer, imdbId);
};

export const fetchUsed = async () => await askEngine('used') as { used: number, limit: number } | null;
