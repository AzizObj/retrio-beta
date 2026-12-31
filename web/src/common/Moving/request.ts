// Copyright (C) 2026 The Noir Authors

import type { Library } from '../OnDevice/onDevice';
import { PERSON } from '../People/room';
import { addUp, isOwn, type Addon, type Chosen, type Lost } from './choose';
import type { From } from './account';
import type { Arrived, Other } from './others';
import { stayHere, type Own } from '../People/people';

// What waits for the next start of the app, and what that start did with it. It stays in the memory of this window: a whole
// library would not fit twice into the storage of the app, and the addresses of add-ons can have a key in them.
const REQUEST = 'moving-request';
const RESULT = 'moving-result';

export type Request = Chosen & {
    person: string | null,
    from: From,
    // The add-ons and the settings of now. The core has written them nowhere yet when nobody changed any.
    here: { addons: Partial<Addon>[], settings: object },
    // Who comes along from the same account, and how it called the person of now.
    others: Other[],
    own: Own,
    // How often the app has started with it already, and how often the core could not read what came of it.
    starts: number,
    refused: number,
};

export type Result = Pick<Request, 'lost' | 'source' | 'from'> & Omit<Arrived, 'lost'> & {
    person: string | null,
    isDone: boolean,
    // What had to come along, to be compared with what is here: titles by their id, and add-ons by their address.
    titles: string[],
    addons: string[],
};

const read = <T>(key: string): T | null => {
    try {
        return JSON.parse(sessionStorage.getItem(key) ?? 'null');
    } catch (_e) {
        return null;
    }
};

const readRequest = (): Request | null => {
    const request = read<Request>(REQUEST);
    return request !== null && request.person === PERSON ? request : null;
};

// Throws when the window has no room for it.
const writeRequest = (request: Request) => sessionStorage.setItem(REQUEST, JSON.stringify(request));

// Without an answer about the others, none of them came.
const writeResult = ({ titles, addons, lost, source, from, others }: Request, isDone: boolean, arrived: Arrived = { came: [], left: others.map(({ name }) => name), lost: [], isOpen: false }) => {
    sessionStorage.removeItem(REQUEST);
    const result: Result = { ...arrived, person: PERSON, isDone, lost: addUp([lost, ...arrived.lost]), source, from, titles: Object.keys(titles), addons: addons.filter(isOwn).map(({ transportUrl }) => transportUrl) };
    sessionStorage.setItem(RESULT, JSON.stringify(result));
};

// Only once.
const takeResult = (): Result | null => {
    const result = read<Result>(RESULT);
    sessionStorage.removeItem(RESULT);
    return result !== null && result.person === PERSON ? result : null;
};

// Everything that the account has and that is not here.
const findMissing = ({ titles, addons, lost }: Result, library: Library, here: Partial<Addon>[]): Lost => {
    const urls = new Set(here.map(({ transportUrl }) => transportUrl));
    return {
        titles: lost.titles + titles.filter((id) => !Object.hasOwn(library, id)).length,
        addons: lost.addons + addons.filter((url) => !urls.has(url)).length,
        marks: lost.marks,
    };
};

const startMoving = (request: Omit<Request, 'person' | 'starts' | 'refused'>) => {
    writeRequest({ ...request, person: PERSON, starts: 0, refused: 0 });
    stayHere();
    window.location.reload();
};

export { findMissing, readRequest, startMoving, takeResult, writeRequest, writeResult };
