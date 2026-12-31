// Copyright (C) 2026 The Noir Authors

import { parseRatings, type Kind, type Ratings } from './parse';

// https://api.mdblist.com/docs — the key goes in the `apikey` parameter.
const BASE = 'https://api.mdblist.com';
const TIMEOUT = 10 * 1000;

// key: MDBList refused the key. limit: too many requests for now. network: no answer that can be read.
export type Failure = 'key' | 'limit' | 'network';

export type MdblistError = Error & { failure: Failure, retryAfter: number | null };

// A field and not a class: the build makes old JavaScript of the code, where a class made from Error loses its name.
export const fail = (failure: Failure, retryAfter: number | null = null): MdblistError => Object.assign(new Error(`MDBList: ${failure}`), { failure, retryAfter });

export const isMdblistError = (error: unknown): error is MdblistError => error instanceof Error && typeof (error as Partial<MdblistError>).failure === 'string';

export type Account = { name: string | null, used: number | null, limit: number | null };

const toCount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

// Null when MDBList does not know the title. The engine passes its answers on, and says 409 without an account.
export const read = async (url: URL, timeout = TIMEOUT): Promise<unknown> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetch(url.href, { signal: controller.signal, headers: { Accept: 'application/json' }, credentials: 'omit' });
        if ([401, 403, 409].includes(response.status)) throw fail('key');
        if (response.status === 429) {
            // It is empty when MDBList does not say, and when the page may not read it.
            const wait = response.headers.get('Retry-After');
            throw fail('limit', wait ? toCount(Number(wait)) : null);
        }
        if (response.status === 404) return null;
        if (!response.ok) throw fail('network');
        return await response.json();
    } catch (error) {
        throw isMdblistError(error) ? error : fail('network');
    } finally {
        clearTimeout(timer);
    }
};

const request = (path: string, key: string) => {
    const url = new URL(path, BASE);
    url.searchParams.set('apikey', key);
    return read(url);
};

// MDBList refuses the kind "any" for an IMDb number, so the request names it.
export const fetchRatings = async (key: string, kind: Kind, imdbId: string): Promise<Ratings | null> => {
    const response = await request(`/imdb/${kind}/${imdbId}`, key);
    return response === null ? null : parseRatings(response, imdbId);
};

export const fetchAccount = async (key: string): Promise<Account> => {
    const response = await request('/user', key) as Record<string, unknown> | null;
    if (response === null) throw fail('key');
    return {
        name: typeof response.username === 'string' && response.username.length > 0 ? response.username : null,
        used: toCount(response.api_requests_count),
        limit: toCount(response.api_requests),
    };
};
