// Copyright (C) 2026 The Noir Authors

// The engine of the app gets films and series from TMDB: through our server, or with the free key of the person. The key goes
// to the engine and never comes back: the page only knows whether there is one, and whether TMDB refused it and nobody else
// answers.
export type Engine = { base: string, ready: boolean, own: boolean, refused: boolean, clock?: boolean };

export type Failure = 'key' | 'offline';

const STORAGE_KEY = 'films-address';
// The engine listens there, and "localhost" can be another program.
const LOCAL = '127.0.0.1';
const KEY_REFUSED = 422;
// The engine tries a key at TMDB before it answers.
const TIMEOUT = 20 * 1000;

// The key stays at the address that it was given to.
const request = (path: string, base: string, options: RequestInit = {}) =>
    fetch(new URL(path, base).href, { ...options, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });

const listeners = new Set<() => void>();

// Null as long as no engine that knows films has answered.
let engine: Engine | null = null;
// An answer counts only when nobody asked or changed anything after its question.
let asked = 0;

const setEngine = (next: Engine | null) => {
    if (JSON.stringify(next) === JSON.stringify(engine)) return;
    engine = next;
    listeners.forEach((listener) => listener());
};

export const getEngine = () => engine;

export const subscribeToEngine = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export const forgetEngine = () => setEngine(null);

// A server on another computer gets no key, and hears nothing of what somebody looks at.
const isLocal = (base: string) => {
    try {
        const { protocol, hostname } = new URL(base);
        return protocol === 'http:' && hostname === LOCAL;
    } catch {
        return false;
    }
};

// Tells whether somebody answered. An engine that is starting does not yet, and Stremio's own server has no films.
export const askEngine = async (base: string | null): Promise<boolean> => {
    const question = ++asked;
    const settle = (next: Engine | null) => {
        if (question === asked) setEngine(next);
    };
    if (base === null || !isLocal(base)) {
        settle(null);
        return true;
    }

    try {
        const response = await request('/films', base);
        const { ready, own, refused, clock } = response.ok ? await response.json() : { ready: null, own: null, refused: null, clock: null };
        settle(typeof ready === 'boolean' ? { base, ready, own: own === true, refused: refused === true, ...(clock === true ? { clock } : {}) } : null);
        return true;
    } catch {
        settle(null);
        return false;
    }
};

// Gives a key to the engine, or an empty one to forget it. The engine tries it before it keeps it.
export const giveKey = async (key: string): Promise<Failure | null> => {
    if (engine === null) return 'offline';

    const { base } = engine;
    try {
        const response = await request('/films/key', base, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key }),
        });
        if (!response.ok) return response.status === KEY_REFUSED ? 'key' : 'offline';
        // The app talks to another engine by now, and that one was asked already.
        if (getEngine()?.base !== base) return null;
        if (key === '') {
            // Our server may answer without the key, and only the engine knows.
            await askEngine(base);
        } else {
            asked++;
            setEngine({ base, ready: true, own: true, refused: false });
        }
        return null;
    } catch {
        return 'offline';
    }
};

// Where the core asks for films in a language, also without a key: the engine still has what it kept. Null without an engine.
export const getAddress = (language: string) =>
    engine === null ? null : new URL(`/films/${language.startsWith('ar') ? 'ar' : 'en'}/manifest.json`, engine.base).href;

// What the lists and pages on the screen were asked with.
export type Asked = { language: string, ready: boolean, refused: boolean };

// Whether they have to be asked for again. A key that TMDB refuses changes nothing on the screen, because somebody may be
// watching, but the next good one does.
export const isAskedAnew = (before: Asked | null, now: Asked) => before !== null &&
    (before.language !== now.language || before.ready !== now.ready || before.refused && !now.refused);

// The first page loads before the engine has answered, so the core starts with the address of the last time.
export const getLastAddress = () => localStorage.getItem(STORAGE_KEY);

// Every profile knows our own films by the address of Cinemeta. Nobody is asked there: what goes to it is for the engine, at the
// address that the core has too. Null while there is none.
export const FILMS_URL = 'https://v3-cinemeta.strem.io/manifest.json';

// Something can stand behind the address when somebody pasted it, and it is the same add-on then. The core sees it so as well.
export const isFilmsUrl = (transportUrl: string) => {
    if (!URL.canParse(transportUrl)) return false;
    const [url, films] = [new URL(transportUrl), new URL(FILMS_URL)];
    return url.hostname === films.hostname && url.pathname === films.pathname;
};

export const getRealUrl = (transportUrl: string) => isFilmsUrl(transportUrl) ? getLastAddress() : transportUrl;

export const saveAddress = (address: string | null) => {
    try {
        if (address === null) localStorage.removeItem(STORAGE_KEY);
        else localStorage.setItem(STORAGE_KEY, address);
    } catch (error) {
        console.error('Films', error);
    }
};
