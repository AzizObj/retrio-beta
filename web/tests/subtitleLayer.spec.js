// Copyright (C) 2026 The Noir Authors

const withHTMLSubtitles = require('@stremio/stremio-video/src/withHTMLSubtitles');

const LINES = 'WEBVTT\n\n00:00.000 --> 00:10.000\nHello\n';

// As much of a page as the layer of the subtitles needs.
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

// A player that knows nothing but the time.
class Film {
    constructor() { this.listeners = {}; }
    on(name, listener) { (this.listeners[name] ??= []).push(listener); }
    emit(name, ...args) { (this.listeners[name] ?? []).forEach((listener) => listener(...args)); }
    dispatch() {}
}
Film.canPlayStream = () => Promise.resolve(true);
Film.manifest = { name: 'Film', external: false, props: ['time'], commands: ['load', 'unload', 'destroy'], events: ['propValue', 'propChanged', 'ended', 'error'] };

// The next time that the page draws.
let frame = null;

const open = async () => {
    let film;
    class Watched extends Film {
        constructor(options) { super(options); film = this; }
    }
    Watched.canPlayStream = Film.canPlayStream;
    Watched.manifest = Film.manifest;
    const containerElement = createElement();
    const video = new (withHTMLSubtitles(Watched))({ containerElement });
    video.on('error', (error) => { throw error; });
    const layer = containerElement.childNodes[0];
    video.dispatch({ type: 'command', commandName: 'addExtraSubtitlesTracks', commandArgs: { tracks: [{ id: 'one', lang: 'eng', label: 'One', origin: 'Test', url: 'http://127.0.0.1/one.vtt', embedded: false, exclusive: true }] } });
    video.dispatch({ type: 'setProp', propName: 'selectedExtraSubtitlesTrackId', propValue: 'one' });
    for (let turn = 0; turn < 60; turn++) await Promise.resolve();
    film.emit('propChanged', 'time', 5000);
    frame();
    return { video, layer };
};

beforeEach(() => {
    global.document = { createElement, createTextNode: () => new Element(), fonts: { removeEventListener: () => {} } };
    global.window = { document: global.document };
    global.HTMLElement = Element;
    global.requestAnimationFrame = (draw) => { frame = draw; return 1; };
    global.cancelAnimationFrame = () => {};
    global.fetch = () => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(LINES), arrayBuffer: () => Promise.resolve(new TextEncoder().encode(LINES).buffer), headers: { get: () => null } });
});
afterEach(() => {
    ['document', 'window', 'HTMLElement', 'requestAnimationFrame', 'cancelAnimationFrame', 'fetch'].forEach((name) => { delete global[name]; });
});

describe('the line that stands on the film', () => {
    it('goes away with the film, and does not stay over the next one', async () => {
        const { video, layer } = await open();
        expect(layer.hasChildNodes()).toBe(true);
        video.dispatch({ type: 'command', commandName: 'unload' });
        expect(layer.hasChildNodes()).toBe(false);
    });
});
