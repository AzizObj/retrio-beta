// Copyright (C) 2026 The Noir Authors

/* global afterAll, beforeAll, describe, expect, it */

const EventEmitter = require('eventemitter3');
const ShellVideo = require('@stremio/stremio-video/src/ShellVideo');

// The shell keeps the speed that the last video had, and says it to whoever asks.
const createShell = (speed) => {
    const events = new EventEmitter();
    const player = {};
    const tell = (name, data) => Promise.resolve().then(() => events.emit('mpv-prop-change', { name, data }));
    return {
        player,
        tell,
        on: (name, listener) => events.on(name, listener),
        off: (name, listener) => events.off(name, listener),
        send: (name, args) => {
            if (name === 'mpv-observe-prop' && args === 'speed') tell('speed', speed);
            if (name === 'mpv-observe-prop' && args === 'mpv-version') tell('mpv-version', 'mpv v0.41.0');
            if (name === 'mpv-set-prop') player[args[0]] = args[1];
            // A film opens with the number that is still set, and nobody hears it when there is none.
            if (name === 'mpv-command' && args[0] === 'loadfile' && (player.sid ?? 'no') !== 'no') tell('sid', Number(player.sid));
        },
    };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const open = (video, url, wishes = {}) => {
    video.dispatch({ type: 'command', commandName: 'unload' });
    // The page asks for these as soon as it knows the film, and the player opens it a moment later.
    Object.entries(wishes).forEach(([propName, propValue]) => video.dispatch({ type: 'setProp', propName, propValue }));
    video.dispatch({ type: 'command', commandName: 'load', commandArgs: { stream: { url }, autoplay: true, time: 0 } });
    return settle();
};

describe('a film in the player of the shell', () => {
    // The player makes the page behind itself clear, and there is none here.
    beforeAll(() => { global.window = {}; });
    afterAll(() => { delete global.window; });

    it('does not start at the speed of the film before', async () => {
        const shell = createShell(1.5);
        await open(new ShellVideo({ shellTransport: shell }), 'http://a/film');
        expect(shell.player.speed).toBe(1);
    });

    it('gets its own speed and picture size, asked for before it opens', async () => {
        const shell = createShell(1);
        const video = new ShellVideo({ shellTransport: shell });
        await open(video, 'http://a/one', { playbackSpeed: 1.25, videoScale: 'cover' });
        expect(shell.player).toMatchObject({ speed: 1.25, panscan: 1 });

        // The next one was never made faster.
        await open(video, 'http://a/two');
        expect(shell.player).toMatchObject({ speed: 1, panscan: 0 });
    });

    it('does not turn on the subtitle that had the same number in the film before', async () => {
        const video = new ShellVideo({ shellTransport: createShell(1) });
        const chosen = [];
        video.on('propChanged', (name, value) => { if (name === 'selectedSubtitlesTrackId') chosen.push(value); });
        video.dispatch({ type: 'observeProp', propName: 'selectedSubtitlesTrackId' });
        await open(video, 'http://a/one');
        video.dispatch({ type: 'setProp', propName: 'selectedSubtitlesTrackId', propValue: 'EMBEDDED_2' });
        chosen.length = 0;
        await open(video, 'http://a/two');
        expect(chosen.length).toBeGreaterThan(0);
        expect(chosen.filter(Boolean)).toEqual([]);
    });

    it('changes at once while it is open', async () => {
        const shell = createShell(1);
        const video = new ShellVideo({ shellTransport: shell });
        await open(video, 'http://a/film');
        video.dispatch({ type: 'setProp', propName: 'playbackSpeed', propValue: 2 });
        video.dispatch({ type: 'setProp', propName: 'videoScale', propValue: 'fill' });
        expect(shell.player).toMatchObject({ speed: 2, keepaspect: false });
    });

    it('waits until both the jump and the network are ready', async () => {
        const shell = createShell(1);
        const video = new ShellVideo({ shellTransport: shell });
        const told = [];
        video.on('propValue', (name, value) => name === 'buffering' && told.push(value));
        video.on('propChanged', (name, value) => name === 'buffering' && told.push(value));
        video.dispatch({ type: 'observeProp', propName: 'buffering' });
        await open(video, 'http://a/film');
        const after = async (name, data) => {
            shell.tell(name, data);
            await settle();
            return told.at(-1);
        };
        // The player says that it does not wait for the network while the jump still does.
        expect(await after('seeking', true)).toBe(true);
        expect(await after('paused-for-cache', false)).toBe(true);
        expect(await after('seeking', false)).toBe(false);
        // The jump is over, and the film is not there yet.
        expect(await after('seeking', true)).toBe(true);
        expect(await after('paused-for-cache', true)).toBe(true);
        expect(await after('seeking', false)).toBe(true);
        expect(await after('paused-for-cache', false)).toBe(false);
        // Nothing of it is left for the next film.
        await after('seeking', true);
        await open(video, 'http://a/next');
        expect(told.at(-1)).toBe(false);
        expect(await after('paused-for-cache', false)).toBe(false);
    });

    it('says what the film knows about the subtitles inside it', async () => {
        const shell = createShell(1);
        const video = new ShellVideo({ shellTransport: shell });
        const told = [];
        video.on('propValue', (name, value) => name === 'subtitlesTracks' && told.push(value));
        video.on('propChanged', (name, value) => name === 'subtitlesTracks' && told.push(value));
        video.dispatch({ type: 'observeProp', propName: 'subtitlesTracks' });
        await open(video, 'http://a/film');
        shell.tell('track-list', [
            { id: 1, type: 'sub', lang: 'ara', forced: true, default: true }, { id: 2, type: 'sub', lang: 'ara', 'hearing-impaired': true }, { id: 3, type: 'sub', lang: 'ara' },
        ]);
        await settle();
        expect(told.pop().map(({ forced, hearing, preferred }) => [forced, hearing, preferred])).toEqual([[true, false, true], [false, true, false], [false, false, false]]);
    });
});
