// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it, jest, beforeEach, afterEach */

const loadSource = require('./loadSource');
const { default: getOpenAddress } = loadSource('src/common/getOpenAddress.ts');

const FILM = 'http://127.0.0.1:11470/film';

const createShell = (answers) => {
    const listeners = new Set();
    return {
        active: true,
        listeners,
        on: (_, listener) => listeners.add(listener),
        off: (_, listener) => listeners.delete(listener),
        send: jest.fn(() => answers.forEach((answer) => listeners.forEach((listener) => listener(answer)))),
    };
};

describe('getOpenAddress', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('takes the answer about its own address', async () => {
        const shell = createShell([{ address: 'other', open: 'wrong' }, { address: FILM, open: 'with a key' }]);
        await expect(getOpenAddress(shell, FILM)).resolves.toBe('with a key');
        expect(shell.send).toHaveBeenCalledWith('read-open-address', FILM);
        expect(shell.listeners.size).toBe(0);
    });

    it('keeps the address when the app does not answer', async () => {
        const shell = createShell([]);
        const open = getOpenAddress(shell, FILM);
        jest.runAllTimers();
        await expect(open).resolves.toBe(FILM);
        expect(shell.listeners.size).toBe(0);
    });

    it('asks nobody in a browser', async () => {
        const shell = { ...createShell([]), active: false };
        await expect(getOpenAddress(shell, FILM)).resolves.toBe(FILM);
        expect(shell.send).not.toHaveBeenCalled();
    });
});
