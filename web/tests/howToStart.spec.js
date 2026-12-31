// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');
global.window = { addEventListener: () => undefined };
global.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
const { getStart } = loadSource('src/routes/Details/Streams/howToStart.ts');
const { getSources, splitSources } = loadSource('src/routes/Details/Sources/getSources.ts');
const { NO_PLACE } = loadSource('src/common/WatchProgress/places.ts');

const RIGHT = { grade: 0, sure: true, note: null };
const SILENT = { grade: 0, sure: false, note: null };
const LATER = { grade: 1, sure: true, note: 'later' };
const MAYBE = { grade: 2, sure: true, note: 'maybe' };
const OTHER = { grade: 3, sure: true, note: 'other' };
const place = { ...NO_PLACE, time: 1100000, link: '#/player/old' };
const LEFT = { link: place.link };
const start = (verdict, before = null, more = {}) => {
    const stream = { url: 'new' };
    const old = before !== null ? { url: 'old' } : null;
    const scales = { judgeSaved: (one) => one === stream ? verdict : before };
    return getStart({ stream, old, place, isChecked: false, isKnown: true, canChange: false, scales, ...more });
};

describe('how the player begins with a source', () => {
    it('leaves the minute of a source that can be another episode', () => {
        expect(start(RIGHT, MAYBE)).toEqual({ isChecked: true, leaves: LEFT, offersPlace: true, note: null });
        expect(start(RIGHT, OTHER)).toEqual({ isChecked: true, leaves: LEFT, offersPlace: false, note: null });
        // The same minute of a file with two episodes is in the other one.
        expect(start(RIGHT, LATER).leaves).toEqual(LEFT);
        expect(start(LATER, RIGHT).leaves).toEqual(LEFT);
        // Nobody has the right one, but the minute of another episode is worth nothing here either.
        expect(start(MAYBE, OTHER)).toMatchObject({ leaves: LEFT, offersPlace: false });
    });

    it('goes on in another file of the same episode', () => {
        expect(start(RIGHT, RIGHT).leaves).toBe(null);
        expect(start(RIGHT).leaves).toBe(null);
        expect(start(LATER, LATER).leaves).toBe(null);
        expect(start(MAYBE, MAYBE).leaves).toBe(null);
    });

    it('says what is wrong only when the app itself had to take it', () => {
        expect(start(MAYBE)).toMatchObject({ isChecked: false, note: 'maybe' });
        expect(start(MAYBE, MAYBE)).toMatchObject({ isChecked: false, leaves: null, note: 'maybe' });
        expect(start(MAYBE, RIGHT, { isChecked: true })).toMatchObject({ isChecked: true, leaves: null, note: null });
        expect(start(LATER).note).toBe(null);
    });

    it('is sure of a source only when nothing can change that', () => {
        expect(start(SILENT).isChecked).toBe(true);
        expect(start(SILENT, null, { canChange: true }).isChecked).toBe(false);
        expect(start(RIGHT, null, { canChange: true }).isChecked).toBe(true);
        // Without the titles of the episodes everything looks fine.
        expect(start(RIGHT, null, { isKnown: false }).isChecked).toBe(false);
        expect(start(RIGHT, RIGHT, { isKnown: false, isChecked: true }).isChecked).toBe(true);
    });
});

describe('the list of the sources', () => {
    const grades = { right: 0, later: 1, maybe: 2, other: 3 };
    const make = (...names) => names.map((name) => name === 'site' ? { name, externalUrl: 'https://a.example' } : { name, url: name });
    const split = (streams, playing = null) => {
        const getGrade = ({ name }) => grades[name] ?? 0;
        const groups = [{ addon: { transportUrl: 'a' }, name: 'A', streams }];
        const { main, doubtful } = splitSources(getSources(groups, playing, getGrade), playing, getGrade);
        return [main, doubtful].map((sources) => sources.map(({ stream }) => stream.name));
    };

    it('puts away what can be another episode', () => {
        expect(split(make('other', 'maybe', 'right', 'site', 'later'))).toEqual([['right', 'later', 'site'], ['maybe', 'other']]);
        expect(split(make('right', 'site'))).toEqual([['right', 'site'], []]);
    });

    it('puts nothing away when there is nothing else', () => {
        expect(split(make('other', 'maybe', 'site'))).toEqual([['maybe', 'other', 'site'], []]);
        expect(split([])).toEqual([[], []]);
    });

    it('never puts away the one that plays', () => {
        const streams = make('right', 'maybe', 'other');
        expect(split(streams, streams[1])).toEqual([['maybe', 'right'], ['other']]);
    });
});
