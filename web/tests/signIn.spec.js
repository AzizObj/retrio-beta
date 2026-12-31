// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */
const loadSource = require('./loadSource');

const { findProblem, getStart, NEXT, PREVIOUS, readAnswer, reduce } = loadSource('src/routes/Intro/signIn.ts');

const at = (step, fields = {}) => ({ ...getStart(null), step, ...fields });
const go = (state, step) => reduce(state, { type: 'go', step });

describe('signing in, one question at a time', () => {
    it('starts with the email, and an address can ask for a new account', () => {
        expect(getStart(null).step).toBe('email');
        expect(getStart('login').step).toBe('email');
        expect(getStart('signup').step).toBe('create');
        expect(getStart('signup').marketing).toBe(false);
    });

    it('goes back the way it came', () => {
        Object.keys(NEXT).forEach((step) => expect(PREVIOUS[NEXT[step]]).toBe(step));
        expect(PREVIOUS.email).toBe(undefined);
    });

    it('forgets the password when the email may change, and keeps the email', () => {
        const state = at('new-password', { email: 'a@b.c', password: 'one', again: 'one' });
        expect(go(state, 'terms')).toMatchObject({ password: 'one', again: 'one' });
        expect(go(go(state, 'terms'), 'new-password')).toMatchObject({ password: 'one', again: 'one' });
        expect(go(state, 'create')).toMatchObject({ email: 'a@b.c', password: '', again: '' });
        expect(go(at('password', { password: 'one' }), 'email').password).toBe('');
        expect(reduce(state, { type: 'start', form: null })).toEqual(getStart(null));
    });

    it('asks again what the person agrees to when the email may change', () => {
        const agreed = { terms: true, privacy: true, marketing: true };
        const none = { terms: false, privacy: false, marketing: false };
        expect(go(at('terms', agreed), 'new-password')).toMatchObject(agreed);
        expect(go(at('new-password', agreed), 'create')).toMatchObject(none);
        expect(go(at('create', agreed), 'email')).toMatchObject(none);
    });

    it('asks for what each page needs', () => {
        expect(findProblem(at('email'), true)).toEqual({ key: 'INVALID_EMAIL' });
        expect(findProblem(at('create', { email: 'a' }), false)).toEqual({ key: 'INVALID_EMAIL' });
        expect(findProblem(at('forgot', { email: 'a@b.c' }), true)).toBe(null);
        expect(findProblem(at('password'), true)).toEqual({ key: 'INVALID_PASSWORD' });
        expect(findProblem(at('new-password', { password: 'one', again: 'two' }), true)).toEqual({ key: 'PASSWORDS_NOMATCH' });
        expect(findProblem(at('new-password', { password: 'one', again: 'one' }), true)).toBe(null);
        expect(findProblem(at('terms', { privacy: true }), true)).toEqual({ key: 'MUST_ACCEPT_TERMS' });
        expect(findProblem(at('terms', { terms: true }), true)).toEqual({ key: 'MUST_ACCEPT_PRIVACY_POLICY' });
        expect(findProblem(at('terms', { terms: true, privacy: true }), true)).toBe(null);
        expect(findProblem(at('guest'), true)).toEqual({ key: 'MUST_ACCEPT_TERMS' });
        expect(findProblem(at('guest', { terms: true }), true)).toBe(null);
    });

    it('stays on the page after a no, and leaves the one that waits for the browser', () => {
        const problem = { key: 'SIGN_IN_FAILED', isAnswer: true };
        expect(reduce(at('password', { busy: true }), { type: 'refuse', problem })).toMatchObject({ step: 'password', busy: false, problem });
        expect(reduce(at('browser'), { type: 'refuse', problem })).toMatchObject({ step: 'email', problem });
        const left = go(at('password', { busy: true }), 'email');
        expect(reduce(left, { type: 'refuse', problem })).toBe(left);
        expect(reduce(at('email'), { type: 'refuse', problem: { key: 'INVALID_EMAIL' } }).problem).toEqual({ key: 'INVALID_EMAIL' });
        expect(reduce(at('password', { problem }), { type: 'write', field: 'password', value: 'x' }).problem).toBe(null);
    });

    it('says the usual answers of the server in our words', () => {
        expect(readAnswer({ type: 'Env', code: 1, message: 'Failed to fetch: x' }, 'password').key).toBe('SIGN_IN_NO_CONNECTION');
        expect(readAnswer({ type: 'API', code: 3, message: 'Wrong passphrase' }, 'password').key).toBe('SIGN_IN_WRONG_PASSWORD');
        expect(readAnswer({ type: 'API', code: 2, message: 'User not found' }, 'password').key).toBe('SIGN_IN_WRONG_PASSWORD');
        expect(readAnswer({ type: 'API', code: 9, message: 'Email already in use' }, 'terms').key).toBe('SIGN_IN_EMAIL_TAKEN');
        expect(readAnswer({ type: 'API', code: 9, message: 'Slow down' }, 'password')).toEqual({ text: 'Slow down', isAnswer: true });
        expect(readAnswer({}, 'browser').key).toBe('SIGN_IN_FAILED');
    });
});
