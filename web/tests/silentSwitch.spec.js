// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, jest, test */

const EventEmitter = require('eventemitter3');
const renderHooks = require('./renderPlayerHooks');

const link = (name) => ({ name, url: `https://files.example/${name}` });

// Lets every answer that is ready arrive.
const settle = async () => {
    for (let turn = 0; turn < 12; turn++) await Promise.resolve();
};

describe('going on by itself when a source says nothing', () => {
    let shell;
    let sources;
    let ways;
    let watched;
    let close;
    let render;

    beforeEach(() => {
        jest.useFakeTimers();
        const events = new EventEmitter();
        shell = { active: true, on: events.on.bind(events), off: events.off.bind(events), emit: events.emit.bind(events), send: jest.fn() };
        sources = [link('b'), link('c')];
        ways = {
            askSources: jest.fn(async () => sources),
            choose: jest.fn((list, failed) => {
                const stream = list.find(({ url }) => !failed.includes(url));
                return stream !== undefined ? { stream, isOtherSource: true, tried: failed } : null;
            }),
            goOn: jest.fn(async () => true),
        };
        watched = { session: { getTime: () => 90000 }, isQuiet: false, isSilent: false, canSwitch: true };
        ({ render, close } = renderHooks((load) => {
            const useSilentSwitch = load('useSilentSwitch');
            return () => useSilentSwitch({ ...watched, ...ways });
        }, { 'stremio/common/Platform': { usePlatform: () => ({ shell: { ...shell } }) } }));
        render();
    });

    afterEach(() => {
        close();
        jest.useRealTimers();
    });

    const become = async (changes) => {
        Object.assign(watched, changes);
        render();
        await settle();
        return render();
    };
    const answer = async (name, size) => {
        shell.emit('film-prepared', { url: `https://files.example/${name}`, size });
        await settle();
        return render();
    };
    const wanted = () => shell.send.mock.calls.map(([, { url }]) => url);

    test('asks nobody anything while the source answers', async () => {
        await become({});
        expect(ways.askSources).not.toHaveBeenCalled();
        expect(shell.send).not.toHaveBeenCalled();
    });

    test('has the next source open at the same second before it goes on with it', async () => {
        await become({ isQuiet: true });
        expect(shell.send).toHaveBeenCalledWith('prepare-film', { url: 'https://files.example/b', time: 90 });
        await answer('b', 1000);
        expect(ways.goOn).not.toHaveBeenCalled();
        expect(await become({ isSilent: true })).toBe(false);
        expect(ways.goOn).toHaveBeenCalledTimes(1);
        expect(ways.goOn.mock.calls[0][0].stream).toBe(sources[0]);
    });

    test('goes on after the window changed its size, and asks only once', async () => {
        await become({ isQuiet: true });
        await answer('b', 1000);
        await become({ isSilent: true });
        await become({});
        expect(ways.askSources).toHaveBeenCalledTimes(1);
        expect(ways.goOn).toHaveBeenCalledTimes(1);
    });

    test('goes past one that does not open, and past one that takes too long', async () => {
        sources = [link('b'), link('c'), link('d')];
        await become({ isQuiet: true });
        await answer('b', null);
        expect(wanted()).toEqual(['https://files.example/b', 'https://files.example/c']);
        jest.advanceTimersByTime(4000);
        await settle();
        expect(wanted()[2]).toBe('https://files.example/d');
        await answer('d', 1000);
        await become({ isSilent: true });
        expect(ways.goOn.mock.calls[0][0].stream).toBe(sources[2]);
    });

    test('gives the best one its chance when none opens in time', async () => {
        await become({ isQuiet: true });
        await answer('b', null);
        await answer('c', null);
        await become({ isSilent: true });
        expect(ways.goOn.mock.calls[0][0].stream).toBe(sources[0]);
    });

    test('lets go of a film that does not open, and listens to it no more', async () => {
        sources = [link('b')];
        await become({ isQuiet: true });
        jest.advanceTimersByTime(4000);
        await settle();
        jest.advanceTimersByTime(1000);
        expect(wanted()).toEqual(['https://files.example/b', null]);
        await answer('b', 1000);
        await become({ isQuiet: false });
        jest.advanceTimersByTime(1000);
        expect(wanted()).toEqual(['https://files.example/b', null]);
    });

    test('says that there is nowhere to go only when there is not', async () => {
        sources = [];
        expect(await become({ isQuiet: true })).toBe(false);
        expect(await become({ isSilent: true })).toBe(true);
        expect(await become({ isQuiet: false, isSilent: false })).toBe(false);
    });

    test('an add-on that fails is nowhere to go either', async () => {
        ways.askSources = jest.fn(async () => { throw new Error('no answer'); });
        await become({ isQuiet: true });
        expect(await become({ isSilent: true })).toBe(true);
    });

    test('stays when the source answers again, and stays quiet about the one it had ready', async () => {
        await become({ isQuiet: true });
        await answer('b', 1000);
        await become({ isQuiet: false });
        jest.advanceTimersByTime(1000);
        expect(wanted().pop()).toBe(null);
        expect(ways.goOn).not.toHaveBeenCalled();
    });

    test('never leaves a film that the person paused', async () => {
        expect(await become({ isQuiet: true, isSilent: true, canSwitch: false })).toBe(true);
        expect(ways.askSources).not.toHaveBeenCalled();
    });
});
