// Copyright (C) 2026 The Noir Authors

import { readAll } from './code';

// Our server keeps one box for every device, as the folder of a cloud does. The boxes are locked before they leave, and the
// name of the room and its key are made from the code of the person. So the server learns neither the code nor what is in a
// box, and whoever does not have the code does not find the room.
const ADDRESS = process.env.SYNC_SERVER ?? null;
const PURPOSE = 'retrio-room-1';
const NAME_SIZE = 16;
const KEY_SIZE = 32;
// The server keeps 24 MB for a room. Nobody has to believe more than that.
const MAX_NEWS = 32 * 1024 * 1024;

type Box = { device: string, text: string };

type Device = { device: string, version: number };

type News = {
    version: number,
    // All that are there now, also those that said nothing new, and which box of theirs is there.
    devices: Device[],
    boxes: Box[],
};

// Nobody made such a room yet, or the code is another one. Or the person took everything away, on one of the devices.
type NoRoom = 'none' | 'gone';

type Room = { address: string, key: string };

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

const findRoom = async (server: string, code: string): Promise<Room> => {
    const secret = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'HKDF', false, ['deriveBits']);
    const how = { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode(PURPOSE) };
    const bytes = new Uint8Array(await crypto.subtle.deriveBits(how, secret, (NAME_SIZE + KEY_SIZE) * 8));
    return { address: `${server}/v1/rooms/${toHex(bytes.subarray(0, NAME_SIZE))}`, key: toHex(bytes.subarray(NAME_SIZE)) };
};

// Nobody else hears where this app was, and nothing of it stays in the browser.
const ask = ({ address, key }: Room, path: string, { headers, ...options }: RequestInit & { headers?: Record<string, string> }) => {
    return fetch(address + path, { ...options, headers: { ...headers, Authorization: `Bearer ${key}` }, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
};

const toError = ({ status }: Response) => new Error(`The server said ${status}`);

const isBox = (box: Partial<Box> | null): box is Box => typeof box?.device === 'string' && typeof box.text === 'string';
const isDevice = (one: Partial<Device> | null): one is Device => typeof one?.device === 'string' && Number.isSafeInteger(one.version);

// What came after a version. With `wait` the server answers when there is something new, or after so many seconds. `except` is
// the device whose box nobody needs.
const readRoom = async (room: Room, { after = 0, wait = 0, except = '', signal }: { after?: number, wait?: number, except?: string, signal?: AbortSignal } = {}): Promise<News | NoRoom> => {
    const response = await ask(room, `?after=${after}&wait=${wait}&except=${except}`, { signal });
    if (response.status === 404) return 'none';
    if (response.status === 410) return 'gone';
    if (!response.ok) throw toError(response);
    const { version, devices, boxes } = response.body !== null ? JSON.parse(new TextDecoder().decode(await readAll(response.body, MAX_NEWS))) : {};
    if (!Number.isSafeInteger(version) || !Array.isArray(devices) || !Array.isArray(boxes)) throw new Error('This is not our server');
    return { version, devices: devices.filter(isDevice), boxes: boxes.filter(isBox) };
};

// The first box makes the room. Tells the version that the box has there.
const saveBox = async (room: Room, { device, text }: Box, signal?: AbortSignal): Promise<number> => {
    const response = await ask(room, `/${device}`, { method: 'PUT', body: text, headers: { 'Content-Type': 'text/plain' }, signal });
    if (!response.ok) throw toError(response);
    const { version } = await response.json();
    if (!Number.isSafeInteger(version)) throw new Error('This is not our server');
    return version;
};

export { ADDRESS, findRoom, readRoom, saveBox };
export type { Device, News, Room };
