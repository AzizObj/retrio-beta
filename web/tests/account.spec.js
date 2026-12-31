// Copyright (C) 2026 The Noir Authors

/* global beforeEach, describe, expect, it, jest */

const loadSource = require('./loadSource');

const { createConnection } = loadSource('src/common/Account/connection.ts');

describe('an account that the engine keeps', () => {
    let open;
    let connection;
    // Every question waits here until the test answers it.
    const ask = (what) => new Promise((resolve) => open.push({ what, answer: (value) => resolve(value) }));
    const settle = async (index, value) => {
        open[index].answer(value);
        await new Promise((resolve) => setImmediate(resolve));
    };

    beforeEach(() => {
        open = [];
        connection = createConnection(ask, null);
    });

    it('shows how it stands, and tells only of what changed', async () => {
        const heard = jest.fn();
        const stop = connection.subscribe(heard);
        connection.look();
        await settle(0, { state: 'off' });
        connection.look();
        await settle(1, { state: 'off' });
        expect([connection.getState(), heard.mock.calls.length]).toEqual([{ account: { state: 'off' }, isBusy: false, hasFailed: false }, 1]);
        stop();
        connection.look();
        await settle(2, { state: 'on' });
        expect([connection.getState().account.state, heard.mock.calls.length]).toEqual(['on', 1]);
    });

    it('keeps what it knows when nobody answers a look', async () => {
        connection = createConnection(ask, { state: 'on' });
        connection.look();
        await settle(0, null);
        expect(connection.getState()).toEqual({ account: { state: 'on' }, isBusy: false, hasFailed: false });
    });

    it('lets no look come between a press and its answer', async () => {
        connection.look();
        connection.leave();
        connection.look();
        connection.connect();
        expect(open.map(({ what }) => what)).toEqual(['', '/leave']);
        // The look was asked before the press, and comes after it.
        await settle(0, { state: 'waiting' });
        expect(connection.getState()).toEqual({ account: null, isBusy: true, hasFailed: false });
        await settle(1, { state: 'off' });
        expect(connection.getState()).toEqual({ account: { state: 'off' }, isBusy: false, hasFailed: false });
    });

    it('says that a press did not work, until something else happens', async () => {
        connection = createConnection(ask, { state: 'waiting' });
        connection.leave();
        await settle(0, null);
        expect(connection.getState()).toEqual({ account: { state: 'waiting' }, isBusy: false, hasFailed: true });
        connection.look();
        await settle(1, { state: 'waiting' });
        expect(connection.getState().hasFailed).toBe(true);
        connection.look();
        await settle(2, { state: 'on' });
        expect(connection.getState()).toEqual({ account: { state: 'on' }, isBusy: false, hasFailed: false });
    });
});
