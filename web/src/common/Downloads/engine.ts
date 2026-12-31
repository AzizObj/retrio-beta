// Copyright (C) 2026 The Noir Authors

// The films that the engine of the app keeps on this computer. It brings them, and this is all that the pages know of it.

import { hasNews, tellOwners } from './owners';

export type DownloadedFilm = {
    id: string,
    type: string,
    name: string,
    poster: string | null,
    background: string | null,
    logo: string | null,
    videoId: string | null,
    season: number | null,
    episode: number | null,
};

type Failure = 'link' | 'kind' | 'room' | 'disk';

type Extra = { key: string, lang?: string, label?: string, here: boolean };

export type Download = {
    id: string,
    // What was said about it when it was asked for. It has no link: that one can hold a key of the person.
    about: { film: DownloadedFilm, stream: Pick<Stream, 'name' | 'description' | 'behaviorHints'> },
    added: number,
    state: 'waiting' | 'running' | 'paused' | 'failed' | 'ready',
    reason?: Failure,
    size: number,
    done: number,
    speed: number,
    stalled: boolean,
    pictures: Extra[],
    subtitles: Extra[],
};

export type DownloadSource = {
    base: string,
    type: string,
    videoId: string,
    stream: Stream,
};

export type Wish = {
    link: string,
    about: Download['about'],
    meta: unknown,
    source: DownloadSource,
    pictures: Record<string, string>,
    subtitles: { lang: string, label: string, link: string }[],
};

// Null as long as no engine that keeps films has answered.
type Downloads = { base: string, films: Download[], room: number } | null;

const GUEST = 'guest';

const listeners = new Set<() => void>();
let downloads: Downloads = null;
let engine: string | null = null;
let account = GUEST;
// The answers come in any order, and only a newer one takes the place of the last.
let asked = 0;
let taken = 0;

// Something changed, so the answers to all that was asked until now are old ones.
const forgetAnswers = () => {
    taken = asked;
};

const takeAnswer = (question: number, answer: Downloads) => {
    if (question <= taken) return;
    taken = question;
    setDownloads(answer);
};

const setDownloads = (next: Downloads) => {
    if (JSON.stringify(next) === JSON.stringify(downloads)) return;
    downloads = next;
    listeners.forEach((listener) => listener());
};

export const getDownloads = () => downloads;

export const subscribeToDownloads = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

// A server on another computer keeps nothing for this one.
const isLocal = (base: string) => {
    try {
        const { protocol, hostname } = new URL(base);
        return protocol === 'http:' && hostname === '127.0.0.1';
    } catch {
        return false;
    }
};

const send = async (action: string, body: object) => {
    if (engine === null) throw new Error('No engine');
    const response = await fetch(new URL(`/saved/${action}`, engine).href, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`The engine answered ${response.status}`);
    return response.json();
};

// Tells whether the engine answered. One that is starting does not yet.
export const refreshDownloads = async (): Promise<boolean> => {
    const question = ++asked;
    const base = engine;
    if (base === null) return true;
    try {
        if (hasNews()) await tellOwners(send);
        const { films, room } = await send('list', { owner: account });
        takeAnswer(question, Array.isArray(films) ? { base, films, room } : null);
        return true;
    } catch {
        takeAnswer(question, null);
        return false;
    }
};

export const connectDownloads = (base: string | null) => {
    engine = base !== null && isLocal(base) ? base : null;
    forgetAnswers();
    if (engine === null) setDownloads(null);
};

export const getDownloadsAccount = () => account;

// Every account has its own films, and they are here again when it comes back.
export const setDownloadsAccount = (id: string | null) => {
    if (account === (id ?? GUEST)) return;
    account = id ?? GUEST;
    forgetAnswers();
    if (downloads !== null) setDownloads({ ...downloads, films: [] });
    refreshDownloads();
};

const change = async (action: string, body: object, onTaken?: (answer: { id: string }) => void) => {
    try {
        const answer = await send(action, body);
        onTaken?.(answer);
    } finally {
        forgetAnswers();
        await refreshDownloads();
    }
};

// Asked for since the app was opened.
const added = new Set<string>();

export const addDownload = (owner: string, wish: Wish) => change('add', { ...wish, owner }, ({ id }) => added.add(id));

// True once for each of them. One can fail before the list ever shows it on its way.
export const takeAdded = (id: string) => added.delete(id);

// What the engine did not take is still in the list, where the person sees it.
const tryToChange = (action: string, body: object) => change(action, body).catch(() => undefined);

export const pauseDownload = (id: string) => tryToChange('pause', { id });

export const resumeDownload = (id: string, link = '') => tryToChange('resume', { id, link });

export const removeDownload = (id: string) => tryToChange('remove', { id });

// Where the film came from. The pages have no use for it, except to ask there for a new link.
export const readSource = async (id: string): Promise<DownloadSource | null> => (await send('source', { id })).source ?? null;
