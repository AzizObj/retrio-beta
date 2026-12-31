// Copyright (C) 2026 The Noir Authors

import receivesWatchActivity from 'stremio/components/AddonDetailsModal/receivesWatchActivity';
import { NO_WAY, visitOnce, type AccountError, type AccountProfile, type Found, type Visit } from './account';
import { askFilms } from './films';
import { inTurns } from './inTurns';
import { toTitles } from './nuvioTitles';

// Reads what somebody has in an account of Nuvio, with the questions that Nuvio's own open source describes
// (github.com/NuvioMedia/self-host). Nothing in the account is changed, and the app does not stay signed in to it.
const SERVER = 'https://api.nuvio.tv';
const TIMEOUT = 30 * 1000;
const LEAVE_TIMEOUT = 5 * 1000;
const ADDON_TIMEOUT = 15 * 1000;

const TITLES_AT_ONCE = 500;
const MARKS_AT_ONCE = 900;
// Their server never gives more places in one answer.
const PLACES_AT_ONCE = 1000;
// Nobody has that many, and a server that always gives one more must not keep the app busy.
const MOST_PAGES = 200;

// The first profile of every account.
const MAIN = 1;
const TOO_OFTEN = 429;
const USER = /^[\da-f-]{36}$/i;
// The app has these itself.
const ITS_OWN = ['v3-cinemeta.strem.io', 'opensubtitles-v3.strem.io'];

type Row = Record<string, unknown>;
// The public key of their app, which is no secret, and the one that opens the account for this visit. Nothing is asked any
// more once the person has gone away.
type Keys = { app?: string, account?: string, away: AbortSignal };
type Room = { index: number, addonsOf: number, hasPin: boolean };

const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value);

const readError = async (response: Response): Promise<AccountError> => {
    if (response.status >= 500) return NO_WAY;
    if (response.status === TOO_OFTEN) return { ...NO_WAY, isTooOften: true };
    const answer: unknown = await response.json().catch(() => null);
    const isWrong = isRow(answer) && [answer.error_code, answer.error].some((word) => word === 'invalid_credentials' || word === 'invalid_grant');
    // The page has its own words for a wrong password, and says nothing in the words of somebody else.
    return { type: 'API', code: response.status, message: isWrong ? 'Wrong password' : '' };
};

const ask = async (path: string, { app, account, away }: Keys, body?: object, change?: RequestInit): Promise<unknown> => {
    const response = await fetch(SERVER + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
            ...(app !== undefined ? { apikey: app } : {}),
            ...(account !== undefined ? { Authorization: `Bearer ${account}` } : {}),
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.any([away, AbortSignal.timeout(TIMEOUT)]),
        // A question has a password or a key in it, and is for nobody else.
        redirect: 'error',
        credentials: 'omit',
        ...change,
    }).catch(() => null);
    if (response === null) throw NO_WAY;
    if (!response.ok) throw await readError(response);
    return response.status === 204 ? null : response.json().catch(() => null);
};

// Their server tells everybody which key an app has to bring, so none of theirs is in this one.
const askForKey = async (away: AbortSignal): Promise<string> => {
    // Nobody has typed anything for it, so whatever is wrong here is not their mistake.
    const about = await ask('/.well-known/nuvio', { away }).catch(() => null);
    if (!isRow(about) || about.service !== 'nuvio' || typeof about.publishable_key !== 'string' || about.publishable_key === '') throw NO_WAY;
    return about.publishable_key;
};

const signIn = async (keys: Keys, email: string, password: string) => {
    const answer = await ask('/auth/v1/token?grant_type=password', keys, { email, password });
    const { access_token: account, user } = isRow(answer) ? answer : {} as Row;
    if (typeof account !== 'string') throw NO_WAY;
    return { keys: { ...keys, account }, user: isRow(user) ? user.id : null };
};

// Only this visit ends: without "local" the person would be signed out on all of their devices.
const leave = async (keys: Keys) => {
    const sayGoodbye = () => ask('/auth/v1/logout?scope=local', keys, {}, { keepalive: true, signal: AbortSignal.timeout(LEAVE_TIMEOUT) });
    await sayGoodbye().catch(sayGoodbye).catch(() => console.error('Moving', 'The account did not take its key back'));
};

// A part that is missing is an error and not an empty library: nobody may believe that all of it came along.
const askForRows = async (path: string, keys: Keys, body?: object): Promise<Row[]> => {
    const rows = await ask(path, keys, body);
    if (!Array.isArray(rows) || !rows.every(isRow)) throw NO_WAY;
    return rows;
};

const readAll = async (atOnce: number, askForPage: (page: number) => Promise<Row[]>) => {
    const rows: Row[] = [];
    for (let page = 0; page < MOST_PAGES; page++) {
        const more = await askForPage(page);
        rows.push(...more);
        if (more.length < atOnce) return rows;
    }
    throw NO_WAY;
};

const readLists = async (keys: Keys, index: number) => {
    const pull = (name: string, body: object, query = '') => askForRows(`/rest/v1/rpc/${name}${query}`, keys, { p_profile_id: index, ...body });
    const [library, progress, watched] = await Promise.all([
        readAll(TITLES_AT_ONCE, (page) => pull('sync_pull_library', { p_limit: TITLES_AT_ONCE, p_offset: page * TITLES_AT_ONCE })),
        // The first question is the one of their own app, which asks for all of them.
        readAll(PLACES_AT_ONCE, (page) => pull('sync_pull_watch_progress', {}, page === 0 ? '' : `?limit=${PLACES_AT_ONCE}&offset=${page * PLACES_AT_ONCE}`)),
        readAll(MARKS_AT_ONCE, (page) => pull('sync_pull_watched_items', { p_page: page + 1, p_page_size: MARKS_AT_ONCE })),
    ]);
    return { library, progress, watched };
};

// Nuvio keeps the address with or without the name of the file.
const toManifestUrl = (value: unknown): string | null => {
    const text = typeof value === 'string' ? value.trim().replace(/^stremio:/i, 'https:') : '';
    if (!URL.canParse(text)) return null;
    const url = new URL(text);
    if (!/^https?:$/.test(url.protocol)) return null;
    if (!url.pathname.endsWith('/manifest.json')) url.pathname = `${url.pathname.replace(/\/+$/, '')}/manifest.json`;
    return url.href;
};

const isInApp = (url: string | null) => url !== null && ITS_OWN.includes(new URL(url).hostname);

// The account has only the address, and the add-on says itself what it is. One that does not answer stays without a
// manifest, and is counted with those that cannot come along.
const askAddon = async (url: string | null, away: AbortSignal) => {
    const found = url === null ? null : await fetch(url, { signal: AbortSignal.any([away, AbortSignal.timeout(ADDON_TIMEOUT)]), credentials: 'omit' })
        .then((response) => response.ok ? response.json() : null)
        .catch(() => null);
    // One that would learn what the person watches is added by hand, where the app explains that and asks.
    const manifest = Array.isArray(found?.resources) && receivesWatchActivity(found) ? null : found;
    return { transportUrl: url, manifest, flags: { official: false, protected: false } };
};

const readAddons = async (keys: Keys, user: string, index: number) => {
    const rows = await askForRows(`/rest/v1/addons?user_id=eq.${user}&profile_id=eq.${index}&select=*&order=sort_order.asc`, keys);
    // Those that the person switched off stay behind.
    const urls = rows.filter(({ enabled }) => enabled !== false).map(({ url }) => toManifestUrl(url)).filter((url) => !isInApp(url));
    return inTurns(urls.filter((url, index) => url === null || urls.indexOf(url) === index), (url) => askAddon(url, keys.away));
};

const readRoom = async (keys: Keys, user: string, { index, addonsOf }: Room, profiles: number): Promise<Found> => {
    const [lists, addons] = await Promise.all([readLists(keys, index), readAddons(keys, user, addonsOf)]).catch((error: AccountError) => {
        throw { ...error, isReading: true };
    });
    return { titles: await toTitles(lists, askFilms(keys.away)), addons, profiles };
};

const toIndex = ({ profile_index: index }: Row) => /^[1-9]\d{0,8}$/.test(String(index)) ? Number(index) : null;

// An account from before Nuvio had profiles has none, and everything belongs to the main one.
const readProfiles = async (keys: Keys, user: string) => {
    const rows = await askForRows('/rest/v1/rpc/sync_pull_profiles', keys, {});
    // Whose it is and whether it is closed is in there, so nothing of it is guessed.
    if (rows.some((row) => toIndex(row) === null)) throw NO_WAY;
    const all = rows.length > 0 ? rows : [{ profile_index: MAIN } as Row];
    const main = Math.min(...all.map((row) => toIndex(row) as number));
    const rooms = new Map<string, Room>();
    const profiles = all.map((row): AccountProfile => {
        const index = toIndex(row) as number;
        // The number of a profile is the same in every account, and the person of this device is known by this name.
        const id = `nuvio-${user}-${index}`;
        rooms.set(id, { index, addonsOf: row.uses_primary_addons === true ? main : index, hasPin: row.pin_enabled === true });
        const name = typeof row.name === 'string' ? row.name.trim() : '';
        // Their pictures are for their own app, so each person gets a cassette of another color.
        return { id, name: name || 'Profile', avatar: index - MAIN, gravatarHash: null, hasPin: row.pin_enabled === true, canManageAddons: true, isMain: index === main };
    });
    return { rooms, profiles: profiles.sort((one, other) => Number(other.isMain) - Number(one.isMain) || (rooms.get(one.id) as Room).index - (rooms.get(other.id) as Room).index) };
};

// Only the server knows a PIN, and it lets nobody try for ever. A wrong one is an answer too, so a question that it refuses
// was not about the PIN.
const openRoom = async (keys: Keys, index: number, pin: string) => {
    const [answer] = await askForRows('/rest/v1/rpc/verify_profile_pin', keys, { p_profile_id: index, p_pin: pin }).catch((error: AccountError) => {
        throw { ...NO_WAY, isTooOften: error.isTooOften === true };
    });
    if (answer?.unlocked === true) return;
    const error: AccountError = { type: 'API', code: 401, message: '', isTooOften: Number(answer?.retry_after_seconds) > 0 };
    throw error;
};

const startVisit = async (keys: Keys, user: string, leave: Visit['leave']): Promise<Visit> => {
    const { rooms, profiles } = await readProfiles(keys, user).catch((error: AccountError) => {
        throw { ...error, isReading: true };
    });
    // Their server gives the library of everybody in the account. Who has closed theirs is asked here all the same, but for the
    // main one: the password of the account takes every PIN off in Nuvio too, and it was just typed.
    const opened = new Set<string>();
    const open = async (id: string, pin: string) => {
        const room = rooms.get(id);
        if (room === undefined) throw NO_WAY;
        await openRoom(keys, room.index, pin);
        opened.add(id);
    };
    const read = async (id: string) => {
        const room = rooms.get(id);
        if (room === undefined || room.hasPin && !opened.has(id)) throw NO_WAY;
        return readRoom(keys, user, room, 1);
    };
    return { found: await readRoom(keys, user, rooms.get(profiles[0].id) as Room, profiles.length), profiles, open, read, leave };
};

const visitNuvio = async (email: string, password: string, withOthers: boolean, away = new AbortController().signal): Promise<Visit> => {
    const { keys, user } = await signIn({ app: await askForKey(away), away }, email, password);
    const start = async (leave: Visit['leave']) => {
        if (typeof user !== 'string' || !USER.test(user)) throw NO_WAY;
        return startVisit(keys, user, leave);
    };
    return visitOnce(start, () => leave(keys), withOthers, away);
};

export { visitNuvio };
