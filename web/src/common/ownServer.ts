// Copyright (C) 2026 The Noir Authors

import { DEFAULT_STREAMING_SERVER_URL } from './CONSTANTS';

type Place = { search: string, hash: string };

// Only a server on this device can be the one of the app. The app writes its own behind everything else that is there.
const readLast = (parameters: string): string | null => {
    const named = new URLSearchParams(parameters).getAll('streamingServerUrl').pop();
    if (named === undefined || !URL.canParse(named)) return null;
    const { origin, hostname, href } = new URL(named);
    return hostname === '127.0.0.1' && href === `${origin}/` && origin.startsWith('http:') ? href : null;
};

// The app names the server that came with it in the address of its first page: the TV app before the "#", the Windows app behind
// it. Behind the "#" a TV may still have the page it was left on.
export const readOwnServer = ({ search, hash }: Place): string | null =>
    readLast(search) ?? readLast(hash.includes('?') ? hash.slice(hash.indexOf('?')) : '');

const KEPT = 'own-server';

// What stands behind the "#" changes with every step, and a link from outside can write there. So only the page that the app
// itself opened is believed, and one that is loaded again, as for another person, takes what that one kept.
export const keepOwnServer = ({ search, hash }: Place, isAgain: boolean, kept: Pick<Storage, 'getItem' | 'setItem'>): string | null => {
    const named = readOwnServer({ search, hash: isAgain ? '' : hash });
    if (named !== null) kept.setItem(KEPT, named);
    return named ?? (isAgain ? kept.getItem(KEPT) : null);
};

const isLoadedAgain = () => performance.getEntriesByType('navigation').some((entry) => (entry as PerformanceNavigationTiming).type === 'reload');

// In a browser no app stands behind the page, and anybody can write a link.
const own = globalThis.chrome?.webview ? keepOwnServer(location, isLoadedAgain(), sessionStorage) : null;

// Null when the app did not name one.
export const getNamedServer = () => own;

export const getOwnServer = () => own ?? DEFAULT_STREAMING_SERVER_URL;

// Another program can have the usual port. The server takes a free one then, a new one at each start, and Windows gives them from here on.
const FIRST_FREE_PORT = 49152;

// The place of an earlier start, where nobody listens any more.
export const isLeftBehind = (url: string, named: string): boolean => {
    if (!URL.canParse(url)) return false;
    const { protocol, hostname, port, href } = new URL(url);
    return protocol === 'http:' && hostname === '127.0.0.1' && Number(port) >= FIRST_FREE_PORT && href !== named;
};

// Where the app itself led somebody at some time, and nobody chose it: the usual place or one that was left behind.
export const isFromTheApp = (url: string, named: string): boolean => url === DEFAULT_STREAMING_SERVER_URL || isLeftBehind(url, named);
