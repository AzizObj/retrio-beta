// Copyright (C) 2026 The Noir Authors

/* global beforeEach, afterEach, describe, it, expect, jest */

const EventEmitter = require('eventemitter3');
const loadSource = require('./loadSource');

const { default: prepareFilm, getFilmAddress } = loadSource('src/common/prepareFilm.ts');

const A = 'https://a.example/a.mkv';
const B = 'https://a.example/b.mkv';

describe('a film that gets ready before somebody presses play', () => {
    let shell;
    let events;

    beforeEach(() => {
        jest.useFakeTimers();
        events = new EventEmitter();
        shell = { send: jest.fn(), on: (name, listener) => events.on(name, listener), off: (name, listener) => events.off(name, listener) };
    });

    afterEach(() => {
        jest.runAllTimers();
        jest.useRealTimers();
    });

    const getWishes = () => shell.send.mock.calls.map(([method, { url, time }]) => [method, url, time]);

    it('is asked for at the second where the person goes on, and tells its size', () => {
        const opened = jest.fn();
        const stop = prepareFilm(shell, A, 90500, opened);
        expect(getWishes()).toEqual([['prepare-film', A, 90.5]]);
        events.emit('film-prepared', { url: B, size: 5 });
        expect(opened).not.toHaveBeenCalled();
        events.emit('film-prepared', { url: A, size: 7 });
        events.emit('film-prepared', { url: A, size: null });
        expect(opened.mock.calls).toEqual([[7], [null]]);
        stop();
        events.emit('film-prepared', { url: A, size: 7 });
        expect(opened).toHaveBeenCalledTimes(2);
    });

    it('goes on without a break when the next page asks for it too', () => {
        prepareFilm(shell, A)();
        const stop = prepareFilm(shell, A);
        jest.runAllTimers();
        expect(getWishes()).toEqual([['prepare-film', A, 0], ['prepare-film', A, 0]]);
        stop();
        jest.runAllTimers();
        expect(getWishes().at(-1)).toEqual(['prepare-film', null, undefined]);
    });

    it('is not stopped by somebody who wanted another one before', () => {
        const stop = prepareFilm(shell, A);
        prepareFilm(shell, B);
        stop();
        jest.runAllTimers();
        expect(getWishes().map(([, url]) => url)).toEqual([A, B]);
    });

    it('is one behind a plain link', () => {
        expect(getFilmAddress({ url: A })).toBe(A);
        expect(getFilmAddress({ url: 'magnet:?xt=urn:btih:1' })).toBe(null);
        expect(getFilmAddress({ infoHash: 'a'.repeat(40), fileIdx: 1 })).toBe(null);
        expect(getFilmAddress({ externalUrl: A })).toBe(null);
        expect(getFilmAddress({ url: A, behaviorHints: { proxyHeaders: { request: { Referer: B } } } })).toBe(null);
    });
});
