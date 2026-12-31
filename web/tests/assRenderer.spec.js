// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, it */

const fs = require('fs');

const file = require.resolve('@stremio/stremio-video/src/withHTMLSubtitles/assRenderer');

const opened = [];
class Octopus {
    constructor(options) {
        this.options = options;
        this.texts = [options.subContent];
        opened.push(this);
    }
    setTrack(text) { this.texts.push(text); }
    setCurrentTime(time) { this.time = time; }
    resize(...size) { this.size = size; }
    dispose() { this.isGone = true; }
}
class Element {
    constructor() { this.style = {}; }
    appendChild(child) { child.parentElement = this; }
    removeChild(child) { child.parentElement = null; }
    querySelector() { return null; }
    getBoundingClientRect() { return { width: 100, height: 100, left: 0, top: 0 }; }
}
const NAMES = ['document', 'window', 'HTMLElement', 'HTMLVideoElement', 'URL', 'atob'];
const before = NAMES.map((name) => global[name]);

beforeEach(() => {
    opened.length = 0;
    global.document = { createElement: () => new Element() };
    global.window = { devicePixelRatio: 1 };
    global.HTMLElement = Element;
    global.HTMLVideoElement = class { };
    global.URL = { createObjectURL: () => 'blob:' };
    global.atob = () => '';
});
afterEach(() => {
    NAMES.forEach((name, index) => { global[name] = before[index]; });
});

// The library itself needs a browser, and Jest cannot load it the way that the file does.
const load = async (name) => name.endsWith('assets') ? { workerSource: '', wasmBinary: '', defaultFont: '', legacyWorkerSource: '' } : Octopus;
const createRenderer = (options) => {
    const module = { exports: {} };
    new Function('module', 'require', 'load', fs.readFileSync(file, 'utf8').replaceAll('import(', 'load('))(module, () => () => ({ width: 100, height: 100, left: 0, top: 0 }), load);
    return module.exports(options);
};
const isThere = async (check) => {
    for (let turn = 0; turn < 100 && !check(); turn++) await new Promise((resolve) => setTimeout(resolve, 5));
};

describe('the page draws a subtitle with styles of its own', () => {
    it('with the times that came while it still opened', async () => {
        const renderer = createRenderer({ containerElement: new Element() });
        const loading = renderer.load({ id: 'one' }, 'first');
        renderer.setTrack('second');
        await isThere(() => opened.length);
        expect(opened[0].texts).toEqual(['second']);
        renderer.setTrack('third');
        expect(opened[0].texts).toEqual(['second']);
        opened[0].options.onReady();
        await loading;
        expect(opened[0].texts).toEqual(['second', 'third']);
        renderer.setTrack('fourth');
        expect(opened[0].texts.at(-1)).toBe('fourth');
        renderer.destroy();
        expect(opened[0].isGone).toBe(true);
    });
});
