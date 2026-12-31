// Copyright (C) 2026 The Noir Authors

// A PIN keeps a child or a guest out of somebody's profile. It is no protection from whoever can read the files of
// this computer: four numbers are soon tried.
export type Pin = {
    salt: string,
    hash: string,
};

const ROUNDS = 200_000;

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

const hash = async (pin: string, salt: string) => {
    const text = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', text.encode(pin), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text.encode(salt), iterations: ROUNDS }, key, 256);
    return toHex(new Uint8Array(bits));
};

const createPin = async (pin: string): Promise<Pin> => {
    const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
    return { salt, hash: await hash(pin, salt) };
};

const isPin = async (pin: string, saved: Pin) => await hash(pin, saved.salt) === saved.hash;

export { createPin, isPin };
