// Copyright (C) 2026 The Noir Authors

import { isUnsure } from '../OnDevice/onDevice';
import { PERSON } from '../People/room';
import { getPeople } from '../People/people';
import { cleanCode, createCode, lock, unlock } from './code';
import { applyNews, getOwners, readLocal } from './local';
import { cleanPieces, compare, findNews, fromKey, isObject, join, remember, type Known, type Local, type Pieces } from './records';
import { forgetRemoved, readRemoved } from './removed';
import { ADDRESS, findRoom, readRoom, saveBox, type Device, type Room } from './server';

// Every device writes a file of its own, to our server or to a folder in the cloud of the person, and reads the files of the
// others. So two devices never write to the same file, and nobody ever has to choose between two versions.
// What the others changed comes in when the app opens, before anything reads it. What changes here goes out while it runs.
const CONFIG = 'sync';
const KNOWN = 'sync-known';
// Stands there while the news of the others comes in.
const HALFWAY = 'sync-halfway';
const SECRET = 'sync-code';
const VERSION = 1;
// The folder is on this computer. Only a cloud that brings its files first is slower, and nobody waits for that.
const WAIT = 2000;
const EVERY = 60 * 1000;

type Config = {
    // The name of our file.
    device: string,
    // Null for our server.
    folder: string | null,
    // When the others were read last.
    last: number | null,
};

type Files = {
    folder: string | null,
    files: { device: string, text: string }[],
    error: string | null,
};

export type SyncState = Config & {
    // With this one.
    devices: number,
    // The folder is not there, the server does not answer for now, the files have another code, or somebody took them all away.
    problem: 'folder' | 'server' | 'code' | 'gone' | null,
};

type Opened = {
    all: Pieces,
    devices: number,
    locked: number,
};

const readConfig = (): Config | null => {
    try {
        const { device, folder, last } = JSON.parse(localStorage.getItem(CONFIG) ?? 'null') ?? {};
        return typeof device === 'string' && (folder === null || typeof folder === 'string') ? { device, folder, last: typeof last === 'number' ? last : null } : null;
    } catch (_e) {
        return null;
    }
};

const readKnown = (): Known => {
    try {
        const known = JSON.parse(localStorage.getItem(KNOWN) ?? '{}');
        return isObject(known) ? known as Known : {};
    } catch (_e) {
        return {};
    }
};

// Null for a box that says nothing. It never keeps the others from being read.
const readContent = (text: string | null): Record<string, unknown> | null => {
    try {
        const content: unknown = JSON.parse(text ?? 'null');
        return isObject(content) && content.version === VERSION && isObject(content.pieces) ? content.pieces : null;
    } catch (_e) {
        return null;
    }
};

const listeners = new Set<() => void>();
const config = readConfig();
let state: SyncState | null = config !== null ? { ...config, devices: 1, problem: null } : null;
let code: string | null = null;
// What all devices together knew when they were read, and what our file says.
let shared: Pieces = {};
let written: string | null = null;
// What this device had last time, when the storage had no room for it.
let unkept: Known | null = null;
// On our server, what we heard there last, and which box of ours is there. Zero before the first time.
let room: Room | null = null;
let version = 0;
let ownVersion = 0;

const keepKnown = (next: Known) => {
    unkept = next;
    localStorage.setItem(KNOWN, JSON.stringify(next));
    unkept = null;
};

const forgetKnown = () => {
    unkept = null;
    localStorage.removeItem(KNOWN);
    localStorage.removeItem(HALFWAY);
    forgetRemoved(readRemoved());
};

// What is here now, next to what was here last time.
const look = (others: Pieces, removed: Record<string, number>) => compare(readLocal(), unkept ?? readKnown(), removed, others, Date.now(), localStorage.getItem(HALFWAY) !== null);

const getState = () => state;

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const setState = (next: SyncState | null) => {
    state = next;
    if (next === null) {
        localStorage.removeItem(CONFIG);
        forgetKnown();
    } else {
        try {
            localStorage.setItem(CONFIG, JSON.stringify({ device: next.device, folder: next.folder, last: next.last }));
        } catch (error) {
            // Without any room it only forgets when it was.
            if (localStorage.getItem(CONFIG) === null) throw error;
            console.error('Sync', error);
        }
    }
    listeners.forEach((listener) => listener());
};

const getWindow = () => (globalThis as unknown as { chrome?: { webview?: EventTarget & { postMessage: (message: string) => void } } }).chrome?.webview;

// Works before the app is there. Null when the shell says nothing in time.
const ask = <T>(send: [method: string, params?: unknown], event: string, isAnswer: (body: T) => boolean, wait: number | null): Promise<T | null> => {
    const shell = getWindow();
    if (shell === undefined) return Promise.resolve(null);

    return new Promise((resolve) => {
        const end = (answer: T | null) => {
            shell.removeEventListener('message', onMessage);
            clearTimeout(timer);
            resolve(answer);
        };
        const onMessage = (message: Event) => {
            try {
                const { data } = message as MessageEvent;
                const [name, body] = (typeof data === 'string' ? JSON.parse(data) : data).args ?? [];
                if (name === event && isAnswer(body)) end(body);
            } catch (_e) {
                // Somebody else's.
            }
        };
        const timer = wait !== null ? setTimeout(() => end(null), wait) : undefined;
        shell.addEventListener('message', onMessage);
        shell.postMessage(JSON.stringify({ id: 1, args: send }));
    });
};

const askFiles = (method: 'sync-choose' | 'sync-read') => ask<Files>([method], 'sync-files', () => true, method === 'sync-read' ? WAIT : null);

const isSecret = ({ name }: { name: string }) => name === SECRET;
const readCode = async () => cleanCode((await ask<{ name: string, value: string | null }>(['read-secret', SECRET], 'secret', isSecret, WAIT))?.value ?? '');
const saveCode = async (value: string | null) => {
    const saved = await ask<{ name: string, value: string | null }>(['save-secret', { name: SECRET, value }], 'secret', isSecret, WAIT);
    if (saved === null || saved.value !== value) throw new Error('Windows did not keep the code');
    code = value;
};

const openFiles = async (files: Files['files'], code: string): Promise<Opened> => {
    const texts = await Promise.all(files.map(({ device, text }) => unlock(code, device, text)));
    const contents = texts.map(readContent);
    const readable = contents.filter((pieces): pieces is Record<string, unknown> => pieces !== null);
    return { all: join(readable.map(cleanPieces)), devices: readable.length, locked: contents.length - readable.length };
};

// A piece that this device did not take keeps the time that it has here. And it learns nothing about somebody whose
// things nobody can see here now.
const learn = (local: Local, own: Pieces, joined: Pieces): Known => {
    const owners = getOwners();
    const heard = Object.keys(joined).filter((key) => own[key] === undefined && owners.includes(fromKey(key)?.[0] ?? ''));
    return remember(Object.fromEntries([...Object.keys(own), ...heard].map((key) => {
        const value = local[key]?.value ?? null;
        return [key, joined[key]?.value === value ? joined[key] : own[key]];
    }).filter(([, piece]) => piece !== undefined)));
};

// Where the files lie. Reading tells what is there, or what is wrong.
type Found = { files: Files['files'], devices: Device[], version: number } | { problem: 'folder' | 'server' | 'code' | 'gone' };

const readFolder = async (): Promise<Found> => {
    const answer = await askFiles('sync-read');
    return answer === null || answer.error !== null || answer.folder === null ? { problem: 'folder' } : { files: answer.files, devices: answer.files.map(({ device }) => ({ device, version: 0 })), version: 0 };
};

// After the first time only what is new, and never our own box again.
const readServer = async (signal: AbortSignal, except?: string): Promise<Found> => {
    if (ADDRESS === null || code === null) return { problem: 'code' };
    try {
        room ??= await findRoom(ADDRESS, code);
        const news = await readRoom(room, { after: version, except, signal });
        if (news === 'gone') return { problem: 'gone' };
        // The code has opened it before, so the server lost it, and every device brings its own box again.
        return news === 'none' ? { files: [], devices: [], version: 0 } : { files: news.boxes, devices: news.devices, version: news.version };
    } catch (error) {
        console.error('Sync', error);
        return { problem: 'server' };
    }
};

// What the others changed meanwhile is only known for now: it comes in at the next start. False when nobody answers.
const hearServer = async (): Promise<boolean> => {
    if (state === null || code === null) return false;
    const { device } = state;
    const isFirst = version === 0;
    const found = await readServer(AbortSignal.timeout(WAIT), isFirst ? undefined : device);
    if (state?.device !== device) return false;
    if ('problem' in found) {
        if (state.problem !== found.problem) setState({ ...state, problem: found.problem });
        return false;
    }
    const opened = await openFiles(found.files, code);
    if (isFirst && opened.devices === 0 && found.files.length > 0) {
        setState({ ...state, problem: 'code' });
        return false;
    }
    shared = join([shared, opened.all]);
    version = found.version;
    // A server that was set up again does not have our box, or an older one.
    if (found.devices.find((one) => one.device === device)?.version !== ownVersion) written = null;
    setState({ ...state, last: Date.now(), devices: countDevices(found.devices, device, opened.locked), problem: null });
    return true;
};

const countDevices = (all: Device[], device: string, locked: number) => Math.max(all.filter((other) => other.device !== device).length - locked, 0) + 1;

const saveFile = async (folder: string | null, device: string, text: string): Promise<string | null> => {
    if (folder !== null) {
        const answer = await ask<{ error: string | null }>(['sync-save', { device, text }], 'sync-saved', () => true, WAIT * 5);
        return answer === null ? 'The shell said nothing' : answer.error;
    }
    if (ADDRESS === null || code === null) return 'There is no server';
    room ??= await findRoom(ADDRESS, code);
    return saveBox(room, { device, text }, AbortSignal.timeout(WAIT * 5)).then((saved) => {
        ownVersion = saved;
        return null;
    }, String);
};

// The others come in. True when the person of this page is not on this device any more.
const takeIn = (opened: Opened): boolean => {
    const removed = readRemoved();
    const before = look(opened.all, removed);
    const joined = join([opened.all, before]);
    shared = joined;
    try {
        // What was changed here stands there first. So it is not lost, and nothing that comes in counts as a change of this
        // device, also when the storage is full, or the computer goes off in the middle.
        try {
            localStorage.setItem(HALFWAY, String(VERSION));
            keepKnown(remember(before));
            forgetRemoved(removed);
        } catch (error) {
            // There is no room for it, so what was changed here goes out before anything comes in. With nothing to say, this
            // device takes what the others have, and needs to know nothing.
            if (Object.keys(findNews(opened.all, joined)).length > 0) throw error;
            localStorage.removeItem(KNOWN);
        }
        applyNews(findNews(before, joined));
        keepKnown(learn(readLocal(), before, joined));
        localStorage.removeItem(HALFWAY);
    } catch (error) {
        console.error('Sync', error);
    }
    return PERSON !== null && !getPeople().people.some(({ id }) => id === PERSON);
};

const sendOut = async (isFirst: boolean) => {
    if (state === null || code === null) return;
    // Without the internet everything waits here, and nobody has to do anything when it is back.
    if (state.folder === null ? !isFirst && !await hearServer() : state.problem !== null) return;

    const { device, folder } = state;
    const removed = readRemoved();
    const own = look(shared, removed);
    const joined = join([shared, own]);
    const pieces = JSON.stringify(joined);
    if (pieces !== written) {
        const text = await lock(code, device, JSON.stringify({ version: VERSION, written: Date.now(), pieces: joined }));
        const error = await saveFile(folder, device, text);
        // Somebody turned it off meanwhile, or chose another folder.
        if (state?.device !== device) return;
        if (error !== null) {
            console.error('Sync', 'The file was not saved', error);
            return;
        }
        shared = joined;
        written = pieces;
        // What the others know better waits for the next start, so it keeps the time that it has here.
        unkept = remember(own);
    }
    // A storage that was full may have room again.
    if (unkept === null) return;
    keepKnown(unkept);
    localStorage.removeItem(HALFWAY);
    forgetRemoved(removed);
};

let sending: Promise<void> | null = null;
const send = (isFirst = false) => {
    // The app is still opening.
    if (isUnsure()) return Promise.resolve();
    sending ??= sendOut(isFirst).catch((error) => console.error('Sync', error)).finally(() => {
        sending = null;
    });
    return sending;
};

let timer: number | undefined;
const watch = () => {
    if (timer !== undefined) return;
    const whenIdle = () => requestIdleCallback(() => send(), { timeout: 5000 });
    timer = window.setInterval(whenIdle, EVERY);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) send();
    });
    whenIdle();
};

// Before the app. Nothing here ever stops it from opening.
const prepareSync = (): Promise<void> | null => {
    // A start that did not get to its end, and could not go back either.
    if (state === null || getWindow() === undefined || isUnsure()) return null;

    const before = state;
    // The app waits for all of it together, and not for one after the other.
    const signal = AbortSignal.timeout(WAIT);
    const readCodeFirst = async () => {
        code = await readCode();
    };
    const find = before.folder === null ? readCodeFirst().then(() => readServer(signal)) : Promise.all([readFolder(), readCodeFirst()]).then(([found]) => found);
    return find.then(async (found) => {
        if ('problem' in found) {
            state = { ...before, problem: found.problem };
            // It is only the internet, and what changes here still goes out today.
            if (found.problem === 'server') watch();
            return;
        }
        const opened = code !== null ? await openFiles(found.files, code) : null;
        if (opened === null || (found.files.length > 0 && opened.devices === 0)) {
            state = { ...before, problem: 'code' };
            return;
        }
        version = found.version;
        ownVersion = found.devices.find(({ device }) => device === before.device)?.version ?? 0;
        const isAway = takeIn(opened);
        setState({ ...before, last: Date.now(), devices: countDevices(found.devices, before.device, opened.locked), problem: null });
        if (!isAway) {
            watch();
            return;
        }
        window.location.reload();
        // Nothing opens any more in a page that goes away.
        await new Promise(() => undefined);
    }).catch((error) => {
        console.error('Sync', error);
    });
};

// Null when the person chose nothing.
const chooseFolder = () => askFiles('sync-choose');

const begin = async (folder: string | null, value: string) => {
    await sending;
    // The same devices, in a folder that moved. For others, nothing from before comes along.
    const isSame = state !== null && code === value;
    if (!isSame) forgetKnown();
    await saveCode(value);
    shared = {};
    written = null;
    room = null;
    version = 0;
    ownVersion = 0;
    if (folder === null) getWindow()?.postMessage(JSON.stringify({ id: 1, args: ['sync-leave'] }));
    setState({ device: isSame && state !== null ? state.device : crypto.randomUUID(), folder, last: null, devices: 1, problem: null });
};

// The first device makes the code. Throws when the folder, or our server, does not take its file.
const startSync = async (folder: string | null): Promise<string> => {
    const made = createCode();
    await begin(folder, made);
    await send(true);
    if (written === null) {
        await stopSync();
        throw new Error('The first file was not saved');
    }
    watch();
    return made;
};

// False when the code opens none of the files. `keepProfile`: the core writes the settings of a new device only after the
// first change, and until then there is no place for the ones of the others.
const joinSync = async ({ folder, files }: Files, text: string, keepProfile: () => Promise<void>): Promise<boolean> => {
    const value = cleanCode(text);
    if (value === null || folder === null) return false;
    if ((await openFiles(files, value)).devices === 0) return false;

    await keepProfile();
    await begin(folder, value);
    window.location.reload();
    return true;
};

// The same without a folder. Throws when the server does not answer.
const joinServer = async (text: string, keepProfile: () => Promise<void>): Promise<boolean> => {
    const value = cleanCode(text);
    if (value === null || ADDRESS === null) return false;
    const news = await readRoom(await findRoom(ADDRESS, value), { signal: AbortSignal.timeout(WAIT * 5) });
    if (typeof news === 'string' || (await openFiles(news.boxes, value)).devices === 0) return false;

    await keepProfile();
    await begin(null, value);
    window.location.reload();
    return true;
};

const stopSync = async () => {
    // The others still hear the last of it.
    await sending;
    await send();
    window.clearInterval(timer);
    timer = undefined;
    setState(null);
    getWindow()?.postMessage(JSON.stringify({ id: 1, args: ['sync-leave'] }));
    await saveCode(null).catch((error) => console.error('Sync', error));
};

const getCode = () => code;

export { chooseFolder, getCode, getState, joinServer, joinSync, prepareSync, startSync, stopSync, subscribe };
export type { Files };
