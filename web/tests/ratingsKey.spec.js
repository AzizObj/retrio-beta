// Copyright (C) 2026 The Noir Authors

/* global beforeEach, describe, expect, it, jest */

const KEY = 'a'.repeat(24);
const OTHER = 'b'.repeat(24);

const storage = new Map();
global.localStorage = {
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => { storage.set(key, value); },
    removeItem: (key) => { storage.delete(key); },
};

// The key is read when the app starts, so every test starts it again. `Windows` keeps what the page gives it.
const start = (saved, kept = null, works = true) => {
    jest.resetModules();
    storage.clear();
    if (saved) storage.set('mdblist-key', saved);
    const vault = { kept };
    const key = require('./loadSource')('src/common/Ratings/key.ts');
    const answer = () => key.onVault(vault.kept, write);
    const write = (value) => {
        if (works) vault.kept = value;
        answer();
    };
    return { ...key, vault, answer };
};

describe('the key of MDBList', () => {
    beforeEach(() => storage.clear());

    it('stays in the storage of a browser', () => {
        const { saveKey, getKeyState, removeKey } = start(null);
        saveKey(KEY);
        expect([getKeyState().key, storage.get('mdblist-key')]).toEqual([KEY, KEY]);
        removeKey();
        expect([getKeyState().key, storage.size]).toEqual([null, 0]);
    });

    it('moves to Windows in the desktop app', () => {
        const { answer, vault, getKeyState } = start(KEY);
        answer();
        expect([getKeyState().key, vault.kept, storage.size]).toEqual([KEY, KEY, 0]);
    });

    it('comes from Windows when the app starts again', () => {
        const { answer, getKeyState, saveKey, removeKey, vault } = start(null, KEY);
        answer();
        expect(getKeyState().key).toBe(KEY);
        saveKey(OTHER);
        expect([getKeyState().key, vault.kept, storage.size]).toEqual([OTHER, OTHER, 0]);
        removeKey();
        expect([getKeyState().key, vault.kept, storage.size]).toEqual([null, null, 0]);
    });

    it('is not lost when Windows does not take it', () => {
        const { answer, getKeyState, saveKey } = start(KEY, null, false);
        answer();
        expect([getKeyState().key, storage.get('mdblist-key')]).toEqual([KEY, KEY]);
        saveKey(OTHER);
        expect([getKeyState().key, storage.get('mdblist-key')]).toEqual([OTHER, OTHER]);
    });
});
