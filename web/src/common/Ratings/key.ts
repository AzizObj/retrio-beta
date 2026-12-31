// Copyright (C) 2026 The Noir Authors

import { room } from '../People/room';

// The MDBList key of the person, kept on this device only. Every person brings their own free key, so the app
// holds no key of its own and nobody's requests count against somebody else's.
const STORAGE_KEY = 'mdblist-key';
// MDBList keys are letters and numbers.
const KEY = /^[A-Za-z0-9]{16,64}$/;

// Refused: MDBList answered that the key does not work, so no more requests are made with it.
export type KeyState = { key: string | null, refused: boolean };

// Gives a key to the desktop app, or null to forget it.
type Vault = (key: string | null) => void;

const listeners = new Set<() => void>();

export const cleanKey = (text: string | null) => {
    const key = text?.trim() ?? '';
    return KEY.test(key) ? key : null;
};

let state: KeyState = { key: cleanKey(room.getItem(STORAGE_KEY)), refused: false };
// In the desktop app Windows keeps the key, locked with the account of the person. A browser has only its own storage,
// where the key lies open.
let vault: Vault | null = null;

const setState = (next: KeyState) => {
    state = next;
    listeners.forEach((listener) => listener());
};

export const getKeyState = () => state;

export const subscribeToKey = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

// Saves first, so a full storage throws and the screen never shows a key that would be lost.
export const saveKey = (key: string) => {
    if (vault === null) room.setItem(STORAGE_KEY, key);
    setState({ key, refused: false });
    vault?.(key);
};

export const removeKey = () => {
    room.removeItem(STORAGE_KEY);
    setState({ key: null, refused: false });
    vault?.(null);
};

export const refuseKey = (key: string) => {
    if (state.key === key && !state.refused) setState({ key, refused: true });
};

// The desktop app tells what it keeps: once when the app starts, and again after every change.
export const onVault = (kept: string | null, write: Vault) => {
    const isFirst = vault === null;
    vault = write;
    const key = cleanKey(kept);
    if (key === state.key) {
        room.removeItem(STORAGE_KEY);
    } else if (state.key === null) {
        setState({ key, refused: false });
    } else if (isFirst) {
        // The key is still where the version before kept it. It leaves there when the next answer has it.
        write(state.key);
    } else {
        // Windows did not take it.
        room.setItem(STORAGE_KEY, state.key);
    }
};
