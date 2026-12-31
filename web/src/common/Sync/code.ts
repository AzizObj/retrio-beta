// Copyright (C) 2026 The Noir Authors

// The files lie in the cloud of the person, where others may read them. So they are locked with a code that the app
// makes: nobody can guess it, and nobody has to think of a password. The other devices get it once, by hand.
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
// 125 bits.
const LENGTH = 25;
const GROUP = 5;
const IV_SIZE = 12;
const PURPOSE = 'retrio-sync-1';
// Far more than any library needs. A few letters can unpack to more than the memory has.
const MAX_SIZE = 64 * 1024 * 1024;

const createCode = () => Array.from(crypto.getRandomValues(new Uint8Array(LENGTH)), (byte) => LETTERS[byte % LETTERS.length]).join('');

// People read O for 0 and I or L for 1.
const cleanCode = (text: string): string | null => {
    const code = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    return code.length === LENGTH && code.split('').every((letter) => LETTERS.includes(letter)) ? code : null;
};

const showCode = (code: string) => code.match(new RegExp(`.{${GROUP}}`, 'g'))?.join('-') ?? code;

const toBytes = (text: string) => new TextEncoder().encode(text);

const toBase64 = (bytes: Uint8Array) => {
    let text = '';
    for (let start = 0; start < bytes.length; start += 0x8000) text += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
    return btoa(text);
};

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

const getKey = async (code: string) => {
    const secret = await crypto.subtle.importKey('raw', toBytes(code), 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: toBytes(PURPOSE) },
        secret, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
};

// Throws, and reads no further, when there is more than that.
const readAll = async (stream: ReadableStream<Uint8Array>, max: number) => {
    const reader = stream.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
        size += next.value.length;
        if (size > max) {
            await reader.cancel();
            throw new Error('This is too large');
        }
        parts.push(next.value);
    }
    const bytes = new Uint8Array(size);
    parts.reduce((at, part) => {
        bytes.set(part, at);
        return at + part.length;
    }, 0);
    return bytes;
};

const pack = (bytes: Uint8Array, way: CompressionStream | DecompressionStream) => {
    return readAll(new Blob([bytes as BlobPart]).stream().pipeThrough(way as ReadableWritablePair<Uint8Array, Uint8Array>), MAX_SIZE);
};

// The device is locked in with it, so a file under the name of another device does not open.
const lock = async (code: string, device: string, text: string): Promise<string> => {
    const iv = crypto.getRandomValues(new Uint8Array(IV_SIZE));
    const small = await pack(toBytes(text), new CompressionStream('gzip'));
    const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: toBytes(device) }, await getKey(code), small as BufferSource);
    return JSON.stringify({ app: 'retrio', version: 1, iv: toBase64(iv), data: toBase64(new Uint8Array(locked)) });
};

// Null when the code is another one, or the file is damaged or comes from a newer app.
const unlock = async (code: string, device: string, file: string): Promise<string | null> => {
    try {
        const { app, version, iv, data } = JSON.parse(file);
        if (app !== 'retrio' || version !== 1) return null;
        const small = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv), additionalData: toBytes(device) }, await getKey(code), fromBase64(data));
        return new TextDecoder().decode(await pack(new Uint8Array(small), new DecompressionStream('gzip')));
    } catch (_e) {
        return null;
    }
};

export { cleanCode, createCode, lock, readAll, showCode, unlock };
