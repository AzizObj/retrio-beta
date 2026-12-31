// Copyright (C) 2026 The Noir Authors

import { getGravatarHashFromUrl } from '../gravatar';

// Where somebody comes from.
export type From = 'stremio' | 'nuvio';
export const FROM: Record<From, string> = { stremio: 'Stremio', nuvio: 'Nuvio' };

// Reads what somebody has in an account of Stremio. Only questions go there: nothing in the account is changed, and the
// app does not sign in with it.
const API = 'https://api.strem.io/api/';
const TIMEOUT = 30 * 1000;
// Nobody waits longer for a goodbye.
const LEAVE_TIMEOUT = 5 * 1000;

export type SignIn =
    { type: 'Login', email: string, password: string, facebook?: boolean } |
    { type: 'Apple', token: string, sub: string, email: string, name: string };

// In the shape that the core gives its errors, so the pages have the same words for both.
export type AccountError = {
    type: 'Env' | 'API',
    code: number,
    message: string,
    // It came after the account let somebody in, so it is not about what they typed.
    isReading?: boolean,
    // Somebody tried so often that the account does not listen for a while.
    isTooOften?: boolean,
};

export type Found = {
    titles: unknown[],
    addons: unknown[],
    // How many profiles the account has. Each has its own library, and only one of them was read.
    profiles: number,
};

// Somebody in the account, with a library and add-ons of their own.
export type AccountProfile = {
    id: string,
    name: string,
    avatar: number | null,
    gravatarHash: string | null,
    hasPin: boolean,
    canManageAddons: boolean,
    isMain: boolean,
};

export type Visit = {
    // What the profile has that the account opens with.
    found: Found,
    // Everybody in the account, the main profile first.
    profiles: AccountProfile[],
    // Shows that this person may come in: a profile with a PIN opens only with it.
    open: (id: string, pin: string) => Promise<void>,
    read: (id: string) => Promise<Found>,
    leave: () => Promise<void>,
};

type User = {
    _id?: string,
    premiumPrefs?: {
        userProfiles?: Record<string, { name?: string | null, avatar?: number | null, gravatar?: string | null, hasPin?: boolean | null, canManageAddons?: boolean | null }> | null,
    } | null,
};

// Nobody can be reached, or nobody understands the answer.
export const NO_WAY: AccountError = { type: 'Env', code: 1, message: '' };

const ask = async (method: string, question: object, change?: RequestInit): Promise<Record<string, unknown> | unknown[]> => {
    const answer = await fetch(API + method, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(question),
        signal: AbortSignal.timeout(TIMEOUT),
        // A question has a password or a key in it, and is for nobody else.
        redirect: 'error',
        ...change,
    }).then((response) => response.json()).catch(() => null);

    const error = answer?.error;
    if (typeof error === 'object' && error !== null) throw { type: 'API', code: Number(error.code) || 0, message: String(error.message ?? '') };
    if (typeof answer?.result !== 'object' || answer.result === null) throw NO_WAY;
    return answer.result;
};

// A part that is missing is an error and not an empty library: nobody may believe that all of it came along.
const readAccount = async (authKey: string, profiles: number): Promise<Found> => {
    const [titles, collection] = await Promise.all([
        ask('datastoreGet', { authKey, collection: 'libraryItem', ids: [], all: true }),
        ask('addonCollectionGet', { type: 'AddonCollectionGet', authKey, update: true }),
    ]).catch((error: AccountError) => {
        throw { ...error, isReading: true };
    });
    const { addons } = collection as { addons?: unknown };
    if (!Array.isArray(titles) || !Array.isArray(addons)) throw NO_WAY;
    return { titles, addons, profiles };
};

const toProfiles = (user: User | null | undefined): AccountProfile[] => Object.entries(user?.premiumPrefs?.userProfiles ?? {})
    .map(([id, { name, avatar, gravatar, hasPin, canManageAddons }]) => ({
        id,
        name: name ?? 'Profile',
        avatar: avatar ?? null,
        gravatarHash: getGravatarHashFromUrl(gravatar ?? undefined),
        hasPin: hasPin === true,
        canManageAddons: canManageAddons !== false,
        isMain: id === user?._id,
    }))
    .sort((one, other) => Number(other.isMain) - Number(one.isMain) || (one.id < other.id ? -1 : 1));

// Also when the app is closed in the middle of it, and once more when it did not arrive.
const leave = async (authKey: string) => {
    const sayGoodbye = () => ask('logout', { type: 'Logout', authKey }, { keepalive: true, signal: AbortSignal.timeout(LEAVE_TIMEOUT) });
    await sayGoodbye().catch(sayGoodbye).catch(() => console.error('Moving', 'The account did not take its key back'));
};

// Each profile has a key of its own. It is only thrown away here: the account may use the same one on another device, and
// nobody there may be signed out.
const startVisit = async (authKey: string, profiles: AccountProfile[], leave: Visit['leave']): Promise<Visit> => {
    const keys = new Map<string, string>();
    const open = async (profileId: string, pin: string) => {
        const { authKey: key, user } = await ask('premiumPrefs/authenticateProfile', { type: 'AuthenticateProfile', authKey, profileId, pin }) as { authKey?: unknown, user?: User };
        // Nobody may get the library of somebody else.
        if (typeof key !== 'string' || user?._id !== profileId) throw NO_WAY;
        keys.set(profileId, key);
    };
    const read = async (id: string) => {
        if (!keys.has(id)) await open(id, '');
        return readAccount(keys.get(id) as string, 1);
    };
    return { found: await readAccount(authKey, profiles.length), profiles, open, read, leave };
};

// The key of a visit is given back at its end, so it stays nowhere. That is at once, unless the others come along too, and
// also when the person goes away while the account is still read.
const visitOnce = async (start: (leave: Visit['leave']) => Promise<Visit>, giveBack: () => Promise<void>, withOthers: boolean, away?: AbortSignal): Promise<Visit> => {
    let left: Promise<void> | null = null;
    const leaveOnce = () => left ??= giveBack();
    away?.addEventListener('abort', leaveOnce, { once: true });
    try {
        if (away?.aborted) throw NO_WAY;
        const visit = await start(leaveOnce);
        if (!withOthers || visit.profiles.length < 2) await leaveOnce();
        return visit;
    } catch (error) {
        await leaveOnce();
        throw error;
    }
};

const visitAccount = async (signIn: SignIn, withOthers: boolean, away?: AbortSignal): Promise<Visit> => {
    const method = signIn.type === 'Apple' ? 'authWithApple' : 'login';
    const { authKey, user } = await ask(method, signIn.type === 'Login' ? { ...signIn, facebook: signIn.facebook === true } : signIn) as { authKey?: unknown, user?: User };
    if (typeof authKey !== 'string') throw NO_WAY;
    return visitOnce((leave) => startVisit(authKey, toProfiles(user), leave), () => leave(authKey), withOthers, away);
};

// Somebody who is signed in already stays it until they move.
const visitOwnAccount = (authKey: string, profiles: AccountProfile[]) => startVisit(authKey, profiles, async () => undefined);

export { visitAccount, visitOnce, visitOwnAccount };
