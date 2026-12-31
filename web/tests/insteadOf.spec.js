// Copyright (C) 2026 The Noir Authors

/* global afterAll, beforeAll, describe, expect, it */

const { WebVTT } = require('vtt.js');
const subtitlesParser = require('@stremio/stremio-video/src/withHTMLSubtitles/subtitlesParser');
const subtitlesRenderer = require('@stremio/stremio-video/src/withHTMLSubtitles/subtitlesRenderer');
const { convert } = require('@stremio/stremio-video/src/withHTMLSubtitles/subtitlesConverter');

// Only what the code asks of a page. Its letters by name are the ones of the page itself.
const document = {
    createTextNode: (text) => ({ text }),
    createElement: (name) => ({
        name, children: [],
        appendChild(child) { this.children.push(child); },
        get textContent() { return this.innerHTML === '&eacute;' ? 'é' : this.innerHTML; },
    }),
};
const show = ({ name, text, children, className, title, lang }) => name === undefined ? text :
    `<${[name, className, title, lang].filter(Boolean).join(' ')}>${children.map(show).join('')}</>`;
const draw = (text) => show(WebVTT.convertCueToDOMTree({ document }, text));

const read = (text) => {
    const parser = new WebVTT.Parser({}, WebVTT.StringDecoder());
    const cues = [], errors = [];
    let isDone = false;
    Object.assign(parser, { oncue: (cue) => cues.push([cue.startTime, cue.endTime, cue.text]), onparsingerror: (error) => errors.push(error.code), onflush: () => { isDone = true; } });
    parser.parse(text);
    return { cues, errors, isDone };
};

beforeAll(() => { global.window = { document }; });
afterAll(() => { delete global.window; });

describe('the lines of a subtitle', () => {
    it('come with their times and all their words', () => {
        const text = '\uFEFFWEBVTT - Title\r\n\r\n1\r\n00:01.500 --> 01:00:02.250 align:start\r\nOne\r\nTwo\r\n\r\n00:00:03,000-->00:00:04,5\r\nThree';
        expect(read(text)).toEqual({ cues: [[1.5, 3602.25, 'One\nTwo'], [3, 4.5, 'Three']], errors: [], isDone: true });
    });

    it('are not the notes, the styles or what has no times', () => {
        const text = 'WEBVTT\n\nNOTE\nmade by hand\n\nSTYLE\n::cue { color: red }\n\nlost words\n\n2\n00:01.000 --> 00:02.000\nSaid\n\nx\ny\n00:03.000 --> 00:04.000\nno';
        expect(read(text).cues).toEqual([[1, 2, 'Said']]);
    });

    it('are all there when an empty line is missing between two, or words are', () => {
        const text = 'WEBVTT\n\n00:01.000 --> 00:02.000\nOne\n00:03.000 --> 00:04.000\nTwo\n\n00:05.000 --> 00:06.000\n\nlost\n\n00:07.000 --> 00:08.000\nThree';
        expect(read(text).cues).toEqual([[1, 2, 'One'], [3, 4, 'Two'], [5, 6, ''], [7, 8, 'Three']]);
    });

    it('are read at once, also when tens of thousands stand together', () => {
        const start = performance.now();
        expect(read(`WEBVTT\n\n${'00:01.000 --> 00:02.000\n'.repeat(50000)}`).cues.length).toBe(50000);
        expect(performance.now() - start).toBeLessThan(2000);
    });

    it('are none in another kind of file', () => {
        expect(read('<html></html>')).toEqual({ cues: [], errors: [0], isDone: false });
        expect(read('WEBVTTX\n\n00:01.000 --> 00:02.000\nNo').errors).toEqual([0]);
    });

    it('go through the player, from a file with the usual form', async () => {
        const cues = await subtitlesParser.parse(convert('1\n00:00:01,000 --> 00:00:03,000\n{\\an8}<i>Up</i> & down\n\n2\n00:00:02,000 --> 00:00:04,000\nمرحبا\n', null));
        expect(cues.times).toEqual([1000, 2000, 3000, 4000]);
        const nodes = subtitlesRenderer.render(cues, 1);
        expect(nodes.map(show)).toEqual(['<div>Up & down</>', '<div>\u200Fمرحبا</>']);
        expect(nodes.map(({ subtitlesTop }) => subtitlesTop)).toEqual([true, false]);
    });
});

describe('the words of a line', () => {
    it('keep their styles', () => {
        expect(draw('<i>a <b>b</b></i><u>c</u><c.big.red>d</c>')).toBe('<div><i>a <b>b</></><u>c</><span>d</></>');
        expect(draw('<v.loud Mary &amp; Tom>hi</v> <lang ar>x</lang> <ruby>漢<rt>kan</ruby>!')).toBe('<div><span Mary & Tom>hi</> <span ar>x</> <ruby>漢<rt>kan</></>!</>');
    });

    it('stay whole around tags that are wrong or unknown', () => {
        expect(draw('<>a<font color="red">b</font></i><i>c</b>d<00:00:01.000>e < f <3 <b>g')).toBe('<div>ab<i>cde < f <3 <b>g</></></>');
        expect(draw('<rt>a</rt><constructor>b<toString>c')).toBe('<div>abc</>');
    });

    it('have the letters that are written by name or number', () => {
        expect(draw('a &amp; b &lt;i&gt; &#39;&#x266a; &eacute; &rlm;&nbsp;AT&T &bad; &#0; &#1114112;')).toBe('<div>a & b <i> \'♪ é \u200f\u00a0AT&T &bad; &#0; &#1114112;</>');
    });

    it('never become a part of the page', () => {
        // A class would take the looks of something in the app.
        expect(WebVTT.convertCueToDOMTree({ document }, '<c.modal-container.overlay>x</c>').children[0].className).toBe(undefined);
        expect(draw('&constructor; &toString;')).toBe('<div>&constructor; &toString;</>');
        expect(draw('<img src=x onerror=alert(1)>&lt;script&gt;alert(1)&lt;/script&gt;<script>x</script>')).toBe('<div><script>alert(1)</script>x</>');
    });

    it('do not fill the page', () => {
        const count = (node) => 1 + (node.children ?? []).reduce((all, child) => all + count(child), 0);
        expect(count(WebVTT.convertCueToDOMTree({ document }, '<b>a</b>'.repeat(100000)))).toBeLessThan(6000);
    });

    it('do not end in thousands of styles inside each other', () => {
        const depth = (node) => node.name === undefined ? 0 : 1 + Math.max(0, ...node.children.map(depth));
        expect(depth(WebVTT.convertCueToDOMTree({ document }, `${'<i>'.repeat(50000)}x`))).toBeLessThan(30);
    });
});

it('leaves a stream in pieces to the browser', () => {
    expect(require('hls.js').isSupported()).toBe(false);
});
