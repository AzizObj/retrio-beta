// Copyright (C) 2026 The Noir Authors

/* global afterEach, describe, expect, it, jest */

const EventEmitter = require('eventemitter3');

// Runs the hook without a page, with a player that only tells what the test makes it tell.
const openVideo = () => {
    const page = {};
    jest.doMock('react', () => ({
        useRef: (current) => ({ current }),
        useState: (first) => {
            page.state = first;
            return [first, (change) => { page.state = change(page.state); }];
        },
        useCallback: (run) => run,
        useEffect: (run) => run(),
    }));
    jest.doMock('@stremio/stremio-video', () => class extends EventEmitter {
        constructor() {
            super();
            page.player = this;
        }
    });
    jest.isolateModules(() => require('./loadSource')('src/routes/Player/useVideo.js')());
    return page;
};

describe('what the app knows about the video', () => {
    afterEach(() => jest.resetModules());

    it('is null as long as the player does not know it', () => {
        const page = openVideo();
        for (const name of ['duration', 'time']) {
            page.player.emit('propChanged', name, undefined);
            expect(page.state[name]).toBe(null);
        }
    });

    it('updates position without replacing the page state, even across other media changes', () => {
        const page = openVideo();
        const first = page.state;
        page.player.emit('propValue', 'time', 400);
        page.player.emit('propChanged', 'buffered', 1200);
        expect(page.state).toBe(first);
        page.player.emit('propChanged', 'duration', 60000);
        const loaded = page.state;
        expect(loaded).not.toBe(first);
        page.player.emit('propChanged', 'time', 750);
        expect(page.state).toBe(loaded);
        expect(loaded.time).toBe(750);
        expect(first.time).toBe(750);
        expect(loaded.buffered).toBe(1200);
    });

    it('is what the player says, a zero too', () => {
        const page = openVideo();
        for (const [name, value] of [['duration', 60000], ['time', 0], ['muted', false]]) {
            page.player.emit('propChanged', name, value);
            expect(page.state[name]).toBe(value);
        }
    });
});
