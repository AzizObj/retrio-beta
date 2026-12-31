// Copyright (C) 2026 The Noir Authors

// What two devices tell each other, piece by piece: one title of a library, one episode that was watched, one setting. The
// newer piece wins, so devices that changed different things while they were apart both keep what they have.
export type Piece = {
    // Null for something that somebody took away. It has to travel too, or another device brings it back.
    value: string | null,
    at: number,
};

export type Pieces = Record<string, Piece>;

// What this device had when it last looked, so that it knows what was changed here and what was taken away.
export type Known = Record<string, [mark: string, at: number]>;

export type Kind = 'person' | 'title' | 'episode' | 'place' | 'entry' | 'setting';

// How long the key of such a piece is. With another length it would be a second name for the same thing.
const KINDS: Record<Kind, number> = { person: 3, title: 3, episode: 4, place: 4, entry: 3, setting: 3 };
// The last day that a date can say.
const LAST = 8.64e15;

// Who it belongs to, what it is, and its name there.
export type Key = [owner: string, kind: Kind, ...name: string[]];

// Pieces with a time of their own. The time of the others is when this device saw the change.
export type Local = Record<string, { value: string, at: number | null }>;

const GONE = '';
const DEVICE = 'device';
const GUEST = 'guest';

// The same person has the same name on every device. Who signs in to an account has other places than a guest, so they
// are somebody else then.
const toOwner = (person: string | null, account: string | null) => {
    const user = account !== null ? `account:${account}` : GUEST;
    return person !== null ? `person:${person}:${user}` : user;
};

const toKey = (...key: Key) => JSON.stringify(key);

const fromKey = (text: string): Key | null => {
    try {
        const key = JSON.parse(text);
        return Array.isArray(key) && key.length >= 3 && key.every((part) => typeof part === 'string') ? key as unknown as Key : null;
    } catch (_e) {
        return null;
    }
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const isPiece = (value: unknown): value is Piece => isObject(value) && (value.value === null || typeof value.value === 'string') &&
    Number.isSafeInteger(value.at) && value.at as number >= 0 && value.at as number <= LAST;

// Whatever another device says that is no piece stays out.
const cleanPieces = (pieces: Record<string, unknown>) => Object.fromEntries(Object.entries(pieces).filter(([text, piece]) => {
    const key = fromKey(text);
    return key !== null && new Map(Object.entries(KINDS)).get(key[1]) === key.length && isPiece(piece);
})) as Pieces;

// The places of a title have the episode in their name too.
const isWholeTitle = (text: string) => {
    const key = fromKey(text);
    return key?.[1] === 'place' && key.length === 3;
};

// A title that knows its watched episodes has all of them, so one that is missing there is not watched any more. A title from
// before the app knew them says nothing.
const createIsUnwatched = (local: Local) => {
    const titles = new Map<string, boolean>();
    return (text: string) => {
        const key = fromKey(text);
        if (key?.[1] !== 'episode') return false;
        const name = toKey(key[0], 'title', key[2]);
        if (!titles.has(name)) titles.set(name, local[name] !== undefined && Array.isArray(JSON.parse(local[name].value)?.state?.watchedVideos));
        return titles.get(name) === true;
    };
};

// Short, and only for this device: it tells whether a piece is still the one from the last time.
const getMark = (value: string | null) => {
    if (value === null) return GONE;
    let one = 0xdeadbeef;
    let two = 0x41c6ce57;
    for (let index = 0; index < value.length; index++) {
        const code = value.charCodeAt(index);
        one = Math.imul(one ^ code, 2654435761);
        two = Math.imul(two ^ code, 1597334677);
    }
    one = Math.imul(one ^ (one >>> 16), 2246822507) ^ Math.imul(two ^ (two >>> 13), 3266489909);
    two = Math.imul(two ^ (two >>> 16), 2246822507) ^ Math.imul(one ^ (one >>> 13), 3266489909);
    return `${(two >>> 0).toString(36)}${(one >>> 0).toString(36)}`;
};

const isNewer = (piece: Piece, other: Piece | undefined) => {
    if (other === undefined || piece.at !== other.at) return other === undefined || piece.at > other.at;
    // The same time on two devices. Both have to choose the same one.
    return (piece.value ?? GONE) > (other.value ?? GONE);
};

const join = (all: Pieces[]): Pieces => all.reduce((joined, pieces) => {
    Object.entries(pieces).forEach(([key, piece]) => {
        if (isNewer(piece, joined[key])) joined[key] = piece;
    });
    return joined;
}, {} as Pieces);

// What this device has to say. A piece that it never heard of, and the others have, does not go over theirs: it is what
// the app starts with. `isHalfway`: the app stopped while the news of the others came in, so what is here now as they have it
// is their change, and not one that was made here.
const compare = (local: Local, known: Known, removed: Record<string, number>, others: Pieces, now: number, isHalfway = false): Pieces => {
    const isUnwatched = createIsUnwatched(local);
    const isTheirs = (key: string, value: string | null) => isHalfway && others[key]?.value === value;
    const pieces: Pieces = {};
    // A clock that is wrong must not win for years. And a change that somebody made here comes after what they saw, also
    // when that came from a device with a clock that is ahead.
    const after = (key: string, at: number) => Math.max(Math.min(at, now), known[key] !== undefined ? known[key][1] + 1 : 0);

    Object.entries(local).forEach(([key, { value, at }]) => {
        const before = known[key];
        const isUnchanged = before !== undefined && before[0] === getMark(value);
        const isDefault = before === undefined && at === null && others[key] !== undefined;
        pieces[key] = { value, at: isUnchanged ? before[1] : isTheirs(key, value) ? others[key].at : isDefault ? 0 : after(key, at ?? now) };
    });
    // What is missing here without having been taken away says nothing.
    Object.entries(known).forEach(([key, [mark, at]]) => {
        if (local[key] !== undefined) return;
        if (mark === GONE) pieces[key] = { value: null, at };
        else if (isUnwatched(key)) pieces[key] = { value: null, at: isTheirs(key, null) ? others[key].at : after(key, now) };
    });
    Object.entries(removed).forEach(([name, at]) => {
        // A whole title goes with every episode of it that anybody knows, also with those that had no room here.
        const start = `${name.slice(0, -1)},`;
        const keys = isWholeTitle(name) ? Object.keys({ ...known, ...others }).filter((key) => key.startsWith(start)) : [name];
        keys.filter((key) => local[key] === undefined && known[key]?.[0] !== GONE).forEach((key) => {
            pieces[key] = { value: null, at: after(key, at) };
        });
    });
    return pieces;
};

const remember = (pieces: Pieces): Known => Object.fromEntries(Object.entries(pieces).map(([key, { value, at }]) => [key, [getMark(value), at]]));

// What the others know better than this device.
const findNews = (own: Pieces, joined: Pieces): Pieces => {
    return Object.fromEntries(Object.entries(joined).filter(([key, { value }]) => value !== (own[key]?.value ?? null)));
};

export { DEVICE, cleanPieces, compare, findNews, fromKey, isObject, join, remember, toKey, toOwner };
