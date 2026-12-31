// Copyright (C) 2026 The Noir Authors

/* global afterEach, describe, expect, it, jest */

const ID = 'tt0111161';

// An engine that answers what the test puts into `answers`, and an app that has just started.
const start = (answers, base = 'http://127.0.0.1:11470') => {
    const engine = { base };
    const loadSource = require('./loadSource');
    global.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
    global.fetch = jest.fn(async (address, options) => {
        const { pathname } = new URL(address);
        const answer = answers[`${options.method ?? 'GET'} ${pathname}`];
        if (answer === undefined) throw new TypeError('Failed to fetch');
        const [status, body, headers] = await answer;
        return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
    });
    return { engine, ...loadSource('src/common/Ratings/account.ts', { '../Films/engine': { getEngine: () => engine.base === null ? null : engine } }) };
};

const failureOf = (asked) => asked.then(() => null, ({ failure, retryAfter }) => [failure, retryAfter]);

describe('the MDBList account', () => {
    afterEach(() => {
        delete global.fetch;
    });

    it('is asked for at the engine, and tells whoever listens', async () => {
        const answers = { 'GET /ratings/account': [200, { state: 'off' }], 'POST /ratings/connect': [200, { state: 'waiting', code: 'WDJB-MJHT' }] };
        const { askAccount, getAccount, subscribeToAccount } = start(answers);
        const heard = jest.fn();
        const stop = subscribeToAccount(heard);
        await askAccount();
        await askAccount();
        expect([getAccount(), heard.mock.calls.length]).toEqual([{ state: 'off' }, 1]);
        await askAccount('/connect');
        expect([getAccount().code, heard.mock.calls.length]).toEqual(['WDJB-MJHT', 2]);
        stop();
        answers['POST /ratings/leave'] = [200, { state: 'off' }];
        await askAccount('/leave');
        expect([getAccount().state, heard.mock.calls.length]).toEqual(['off', 2]);
    });

    it('stays as it was when nobody answers', async () => {
        const answers = { 'GET /ratings/account': [200, { state: 'on', name: 'someone' }] };
        const { askAccount, getAccount } = start(answers);
        await askAccount();
        delete answers['GET /ratings/account'];
        await expect(askAccount()).resolves.toBe(null);
        answers['GET /ratings/account'] = [500, 'broken'];
        await expect(askAccount()).resolves.toBe(null);
        expect(getAccount().state).toBe('on');
    });

    it('believes only the last question', async () => {
        let late;
        const answers = { 'GET /ratings/account': new Promise((resolve) => { late = resolve; }), 'POST /ratings/leave': [200, { state: 'off' }] };
        const { askAccount, getAccount } = start(answers);
        const first = askAccount();
        await askAccount('/leave');
        late([200, { state: 'on' }]);
        await first;
        expect(getAccount().state).toBe('off');
    });

    it('is checked once for every engine, and again when it did not answer', async () => {
        const answers = {};
        const { checkAccount } = start(answers);
        await checkAccount('a');
        answers['GET /ratings/account'] = [200, { state: 'off' }];
        await checkAccount('a');
        await checkAccount('a');
        await checkAccount('b');
        expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    it('gives the scores, and says why there are none', async () => {
        const path = `GET /ratings/movie/${ID}`;
        const answers = { [path]: [200, { ratings: [{ source: 'tomatoes', value: 91 }] }], 'GET /ratings/used': [200, { used: 3, limit: 1000 }] };
        const { fetchAccountRatings, fetchUsed } = start(answers);
        await expect(fetchAccountRatings('movie', ID)).resolves.toMatchObject({ tomatoes: { percent: 91 } });
        await expect(fetchUsed()).resolves.toEqual({ used: 3, limit: 1000 });
        answers[path] = [404, 'no such title'];
        await expect(fetchAccountRatings('movie', ID)).resolves.toBe(null);
        for (const [status, headers, failure] of [[409, {}, ['key', null]], [429, { 'Retry-After': '90' }, ['limit', 90]], [502, {}, ['network', null]]]) {
            answers[path] = [status, 'no', headers];
            await expect(failureOf(fetchAccountRatings('movie', ID))).resolves.toEqual(failure);
        }
    });

    it('hears that there are scores without an account, and that they are over', async () => {
        const path = `GET /ratings/movie/${ID}`;
        const answers = { 'GET /ratings/account': [200, { state: 'none', shared: true }], [path]: [200, { ratings: [{ source: 'imdb', value: 8.1 }] }] };
        const { askAccount, fetchAccountRatings, getAccount } = start(answers);
        await askAccount();
        expect(getAccount()).toEqual({ state: 'none', shared: true });
        await expect(fetchAccountRatings('movie', ID)).resolves.toMatchObject({ imdb: { rating: '8.1' } });
        // MDBList refused the key of the app: the page asks how it stands, and hears that nothing is shared anymore.
        Object.assign(answers, { [path]: [409, 'not connected'], 'GET /ratings/account': [200, { state: 'none' }] });
        await expect(failureOf(fetchAccountRatings('movie', ID))).resolves.toEqual(['key', null]);
        await askAccount();
        expect(getAccount().shared).toBe(undefined);
    });

    it('asks nobody without an engine', async () => {
        const { askAccount, fetchAccountRatings } = start({}, null);
        await expect(askAccount()).resolves.toBe(null);
        // Not null: that would say for a whole day that the title has no scores.
        await expect(failureOf(fetchAccountRatings('movie', ID))).resolves.toEqual(['network', null]);
        expect(global.fetch).not.toHaveBeenCalled();
    });
});
