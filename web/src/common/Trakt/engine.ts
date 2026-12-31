// Copyright (C) 2026 The Noir Authors

import type { Account, Question } from '../Account';
import { getEngine } from '../Films/engine';

// The engine of the app talks to Trakt, and keeps what opens the account. The page only hears how it stands.
export type Trakt = Account & {
    // How many titles have not reached Trakt yet.
    waiting: number,
};

export type Title = {
    type: 'movie' | 'series',
    imdb: string,
    name: string,
    year?: number,
    season?: number,
    number?: number,
};

// "at" says that it still plays, in case the app goes away without a word.
export type Watch = Title & { action: 'start' | 'at' | 'pause' | 'stop', progress: number };

const TIMEOUT = 25 * 1000;

// Everybody who uses this device has an account of their own there.
const request = (base: string, person: string, what: string, options: RequestInit) =>
    fetch(new URL(`/trakt/${person}${what}`, base).href, { ...options, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });

// Null when nobody answers, and with an engine that has no Trakt.
export const askTrakt = async (person: string, what: Question = ''): Promise<Trakt | null> => {
    const base = getEngine()?.base;
    if (base === undefined) return null;
    try {
        const response = await request(base, person, what, { method: what === '' ? 'GET' : 'POST' });
        return response.ok ? await response.json() : null;
    } catch {
        return null;
    }
};

// One after the other, so that the end of a title never comes before its beginning.
let line: Promise<unknown> = Promise.resolve();

// When the page goes away, nothing that waits for something else leaves anymore.
export const tellTrakt = (person: string, watch: Watch, isLeaving = false) => {
    const base = getEngine()?.base;
    if (base === undefined) return;
    const send = () => request(base, person, '/watch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(watch),
        // The last one leaves together with the page.
        keepalive: true,
    });
    line = (isLeaving ? send() : line.then(send)).catch(() => undefined);
};
