// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, it, jest */

const withHTMLSubtitles = require('@stremio/stremio-video/src/withHTMLSubtitles');

const ASS = '[Script Info]\nScriptType: v4.00+\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:10.00,0:00:12.00,Sign,,0,0,0,,Hello';
const TRACK = { id: 'one', lang: 'eng', label: 'One', origin: 'Test', url: 'http://127.0.0.1/one.ass', embedded: false, exclusive: true };

class Element {
    constructor() {
        this.style = {};
        this.childNodes = [];
        this.ownerDocument = global.document;
    }
    get lastChild() { return this.childNodes[this.childNodes.length - 1]; }
    hasChildNodes() { return this.childNodes.length > 0; }
    appendChild(child) { this.childNodes.push(child); return child; }
    removeChild(child) { this.childNodes.splice(this.childNodes.indexOf(child), 1); return child; }
    querySelector() { return null; }
    getContext() { return null; }
}
const createElement = () => new Element();

const settle = async () => {
    for (let turn = 0; turn < 60; turn++) await Promise.resolve();
};

// The player of the shell: it keeps what it is told, and has the subtitles that it was given.
let opened = null;
const open = () => {
    const films = [];
    const delays = [];
    class Film {
        constructor() { this.listeners = {}; films.push(this); }
        on(name, listener) { (this.listeners[name] ??= []).push(listener); }
        emit(name, ...args) { (this.listeners[name] ?? []).forEach((listener) => listener(...args)); }
        dispatch(action) { if (action.propName === 'subtitlesDelay') delays.push(action.propValue); }
    }
    Film.canPlayStream = () => Promise.resolve(true);
    Film.manifest = { name: 'Film', external: false, props: ['time', 'subtitlesTracks'], commands: ['load', 'unload', 'destroy'], events: ['propValue', 'propChanged', 'ended', 'error'] };

    const said = [];
    const shellTransport = { capabilities: { nativeAssSubtitles: true }, send: (name, args) => said.push([name, ...args]) };
    const video = new (withHTMLSubtitles(Film))({ containerElement: createElement(), shellTransport });
    video.on('error', (error) => { throw error; });
    opened = video;
    const [film] = films;
    const has = (...titles) => film.emit('propChanged', 'subtitlesTracks', titles.map(([id, title]) => ({ id: `EMBEDDED_${id}`, nativeExternal: true, nativeExternalTitle: title })));
    const added = () => said.filter(([, command]) => command === 'sub-add');
    return { film, video, said, delays, has, added };
};

const choose = async (video) => {
    video.dispatch({ type: 'command', commandName: 'addExtraSubtitlesTracks', commandArgs: { tracks: [TRACK] } });
    video.dispatch({ type: 'setProp', propName: 'selectedExtraSubtitlesTrackId', propValue: 'one' });
    await settle();
};

beforeEach(() => {
    global.document = { createElement, createTextNode: () => new Element(), fonts: { removeEventListener: () => undefined } };
    global.window = { document: global.document };
    global.HTMLElement = Element;
    global.requestAnimationFrame = () => 1;
    global.cancelAnimationFrame = () => undefined;
    global.fetch = jest.fn(() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(ASS), arrayBuffer: () => Promise.resolve(new TextEncoder().encode(ASS).buffer), headers: { get: () => null } }));
});
afterEach(() => {
    opened.dispatch({ type: 'command', commandName: 'unload' });
    ['document', 'window', 'HTMLElement', 'requestAnimationFrame', 'cancelAnimationFrame', 'fetch'].forEach((name) => { delete global[name]; });
});

describe('a subtitle with styles of its own', () => {
    it('gets to the player as text, because the streaming server opens only for the app', async () => {
        const { film, video, added } = open();
        film.emit('propChanged', 'time', 5000);
        await choose(video);
        expect(added()).toHaveLength(1);
        expect(added()[0][2]).toBe(`memory://${ASS}`);
    });

    it('waits for the film to open, which would take it away', async () => {
        const { film, video, added } = open();
        await choose(video);
        expect(added()).toHaveLength(0);
        // The player of the shell knows no time at all before that.
        film.emit('propChanged', 'time', null);
        film.emit('propChanged', 'time', undefined);
        expect(added()).toHaveLength(0);
        film.emit('propChanged', 'time', 0);
        film.emit('propChanged', 'time', 1000);
        expect(added()).toHaveLength(1);
    });

    it('keeps its delay until the one with the new times is there, which brings the new one', async () => {
        const { film, video, delays, has, added } = open();
        film.emit('propChanged', 'time', 11000);
        await choose(video);
        has([1, added()[0][4]]);
        const setDelay = (propValue) => video.dispatch({ type: 'setProp', propName: 'extraSubtitlesDelay', propValue });
        setDelay(-800);
        expect(delays.at(-1)).toBe(-0.8);
        video.dispatch({ type: 'command', commandName: 'setExtraSubtitlesTiming', commandArgs: { id: 'one', segments: [{ from: 0, rate: 1, offset: -0.8 }], delay: 0 } });
        setDelay(0);
        expect(delays.at(-1)).toBe(-0.8);
        // On screen it was from 9.2 to 11.2 seconds, and it still is.
        expect(added()[1][2]).toContain('0:00:09.20,0:00:11.20');
        has([1, added()[0][4]], [2, added()[1][4]]);
        expect(delays.at(-1)).toBe(0);
    });

    it('has its saved time at once, because nobody has read it yet', async () => {
        const { film, video, has, added } = open();
        film.emit('propChanged', 'time', 11000);
        await choose(video);
        has([1, added()[0][4]]);
        video.dispatch({ type: 'command', commandName: 'setExtraSubtitlesTiming', commandArgs: { id: 'one', segments: [{ from: 0, rate: 1, offset: 1.2 }], isRead: false } });
        expect(added()[1][2]).toContain('0:00:11.20,0:00:13.20');
    });

    it('has its new time for who goes back to it', async () => {
        const { film, video, has, added } = open();
        film.emit('propChanged', 'time', 11000);
        await choose(video);
        has([1, added()[0][4]]);
        video.dispatch({ type: 'command', commandName: 'setExtraSubtitlesTiming', commandArgs: { id: 'one', segments: [{ from: 0, rate: 1, offset: 1 }] } });
        expect(added()[1][2]).toContain('0:00:10.00,0:00:12.00');
        has([1, added()[0][4]], [2, added()[1][4]]);
        film.emit('propChanged', 'time', 12000);
        expect(added()).toHaveLength(2);
        film.emit('propChanged', 'time', 4000);
        expect(added()).toHaveLength(3);
        expect(added()[2][2]).toContain('0:00:11.00,0:00:13.00');
        film.emit('propChanged', 'time', 3000);
        expect(added()).toHaveLength(3);
    });

    it('goes to the player once more when that says nothing, and is drawn by the page when that does not help', async () => {
        const { film, video, said, has, added } = open();
        film.emit('propChanged', 'time', 5000);
        await choose(video);
        has([1, added()[0][4]]);
        jest.useFakeTimers();
        video.dispatch({ type: 'command', commandName: 'setExtraSubtitlesTiming', commandArgs: { id: 'one', segments: [{ from: 0, rate: 1, offset: 5 }] } });
        expect(added()).toHaveLength(2);
        jest.advanceTimersByTime(10000);
        expect(added()).toHaveLength(3);
        expect(added()[2][2]).toContain('0:00:15.00,0:00:17.00');
        expect(said.some(([, command]) => command === 'sub-remove')).toBe(false);
        jest.advanceTimersByTime(10000);
        jest.useRealTimers();
        await settle();
        expect(added()).toHaveLength(3);
        // The old times are not there any more.
        expect(said.filter(([, command]) => command === 'sub-remove')).toEqual([['mpv-command', 'sub-remove', '1']]);
    });

    it('is drawn by the page also when a new timing always comes before the player gives up, and is not announced again', async () => {
        const { film, video, said, has, added } = open();
        const loaded = [];
        video.on('extraSubtitlesTrackLoaded', (track) => loaded.push(track.id));
        film.emit('propChanged', 'time', 5000);
        await choose(video);
        has([1, added()[0][4]]);
        expect(loaded).toEqual(['one']);
        jest.useFakeTimers();
        const removed = () => said.filter(([, command]) => command === 'sub-remove').length;
        for (const offset of [5, 6]) {
            expect(removed()).toBe(0);
            video.dispatch({ type: 'command', commandName: 'setExtraSubtitlesTiming', commandArgs: { id: 'one', segments: [{ from: 0, rate: 1, offset }] } });
            jest.advanceTimersByTime(15000);
        }
        // Nothing is asked of the player any more, also not while the page still opens the subtitle.
        const last = added().length;
        video.dispatch({ type: 'command', commandName: 'setExtraSubtitlesTiming', commandArgs: { id: 'one', segments: [{ from: 0, rate: 1, offset: 6.5 }] } });
        expect(added()).toHaveLength(last);
        jest.useRealTimers();
        await settle();
        expect(removed()).toBe(1);
        expect(loaded).toEqual(['one']);
        // The page has the lines now, so another timing does not go to the player.
        const before = added().length;
        video.dispatch({ type: 'command', commandName: 'setExtraSubtitlesTiming', commandArgs: { id: 'one', segments: [{ from: 0, rate: 1, offset: 7 }] } });
        expect(added()).toHaveLength(before);
    });

    it('stays on the film until the one with the new times is there, and is not downloaded again', async () => {
        const { film, video, said, has, added } = open();
        film.emit('propChanged', 'time', 5000);
        await choose(video);
        const first = added()[0][4];
        has([1, first]);
        expect(said.at(-1)).toEqual(['mpv-set-prop', 'sid', '1']);

        video.dispatch({ type: 'command', commandName: 'setExtraSubtitlesTiming', commandArgs: { id: 'one', segments: [{ from: 0, rate: 1, offset: 5 }] } });
        expect(added()).toHaveLength(2);
        expect(added()[1][2]).toContain('0:00:15.00,0:00:17.00');
        expect(said.some(([, command]) => command === 'sub-remove')).toBe(false);
        has([1, first], [2, added()[1][4]]);
        expect(said.slice(-2)).toEqual([['mpv-set-prop', 'sid', '2'], ['mpv-command', 'sub-remove', '1']]);
        expect(global.fetch).toHaveBeenCalledTimes(1);
    });
});
