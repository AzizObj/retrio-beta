// Copyright (C) 2026 The Noir Authors

// Stands where the player asks for "vtt.js", whose licence does not go together with the one of the app. It is written from the
// standard (https://www.w3.org/TR/webvtt1/), and has only what the player uses: the lines of a subtitle with their times, and
// the words of a line as elements of the page. What a subtitle says is always text, and never becomes a part of the page.

const TIME = '(?:(\\d+):)?(\\d{1,2}):(\\d{1,2})[.,](\\d{1,3})';
const TIMES = new RegExp(`^\\s*${TIME}\\s*-->\\s*${TIME}(?!\\S)`);
const TIME_TAG = new RegExp(`^${TIME}$`);

const toSeconds = ([hours = '0', minutes, seconds, part]) => Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds) + Number(part.padEnd(3, '0')) / 1000;

const hasTimes = (line) => line !== undefined && line.includes('-->');

// A block ends at an empty line. Without its times it is a note, a style or something else that nobody says.
const readCue = (lines, start) => {
    const place = hasTimes(lines[start]) ? start : start + 1;
    const times = hasTimes(lines[place]) ? TIMES.exec(lines[place]) : null;
    if (times === null) return null;
    // The words end where other times begin, also when the empty line between them is missing.
    let end = place + 1;
    while (end < lines.length && !hasTimes(lines[end])) end++;
    return { cue: { startTime: toSeconds(times.slice(1, 5)), endTime: toSeconds(times.slice(5, 9)), text: lines.slice(place + 1, end).join('\n') }, end };
};

function Parser() {
    this.oncue = null;
    this.onparsingerror = null;
    this.onflush = null;
}

Parser.prototype.parse = function(text) {
    const [head, ...lines] = text.replace(/^\uFEFF/, '').replace(/\0/g, '\uFFFD').split(/\r\n|\r|\n/);
    if (!/^WEBVTT(?!\S)/.test(head)) {
        this.onparsingerror?.({ code: 0, message: 'This is no WebVTT' });
        return;
    }
    let block = [];
    lines.concat('').forEach((line) => {
        if (line !== '') {
            block.push(line);
            return;
        }
        for (let found = readCue(block, 0); found !== null; found = readCue(block, found.end)) this.oncue?.(found.cue);
        block = [];
    });
    this.onflush?.();
};

const LETTERS = new Map(Object.entries({ amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: '\u00a0', lrm: '\u200e', rlm: '\u200f' }));
const LETTER = /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,30}));/g;
// The page knows the names of all the others. It only gets the name of one letter to read, never what a subtitle says.
const askPage = (document, name) => {
    const area = document.createElement('textarea');
    area.innerHTML = name;
    return area.textContent;
};
const toWords = (document, text) => text.replace(LETTER, (all, number, hex, name) => {
    if (name !== undefined) return LETTERS.get(name) ?? askPage(document, all);
    const code = number !== undefined ? Number(number) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
});

const ELEMENTS = { b: 'b', i: 'i', u: 'u', c: 'span', ruby: 'ruby', rt: 'rt', v: 'span', lang: 'span' };
// Nobody writes more of them inside each other, and a page gets slow from thousands.
const MOST_OPEN = 20;
// A screen has no place for so many letters, and a page stands still while it makes elements for millions.
const MOST_LETTERS = 20000;
// What stands after the name of such a tag.
const NOTES = { v: 'title', lang: 'lang' };
// The standard reads every < as the start of a tag. People also write "I <3 you", and those are words.
const PARTS = /<((?:[a-zA-Z0-9/][^<>]*)?)>|[^<]+|</g;
// The classes that a subtitle gives stay out: they are names for a style of its own, and here they would be the ones of the app.
const TAG = /^([a-z]+)(?:\.[^.\s]*)*(?:\s+([^]*))?$/;

const convertCueToDOMTree = ({ document }, text) => {
    const root = document.createElement('div');
    // The tags that are open, with the innermost one at the end.
    const open = [{ name: null, element: root }];
    const last = () => open[open.length - 1];
    const close = (name) => {
        if (name === 'ruby' && last().name === 'rt') open.pop();
        if (last().name === name) open.pop();
    };

    Array.from(text.slice(0, MOST_LETTERS).matchAll(PARTS)).forEach(([all, tag]) => {
        if (tag === undefined) {
            last().element.appendChild(document.createTextNode(toWords(document, all)));
            return;
        }
        if (tag[0] === '/') {
            close(tag.slice(1).trim());
            return;
        }
        // The time from which on the rest is said. The player shows the whole line at once.
        if (TIME_TAG.test(tag)) return;
        if (open.length > MOST_OPEN) return;
        const [, name, note] = TAG.exec(tag) ?? [];
        if (!Object.prototype.hasOwnProperty.call(ELEMENTS, name) || name === 'rt' && last().name !== 'ruby') return;
        const element = document.createElement(ELEMENTS[name]);
        if (NOTES[name] !== undefined && note) element[NOTES[name]] = toWords(document, note.trim());
        last().element.appendChild(element);
        open.push({ name, element });
    });
    return root;
};

module.exports = { WebVTT: { Parser, StringDecoder: () => null, convertCueToDOMTree } };
