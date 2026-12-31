// Copyright (C) 2026 The Noir Authors

/* global beforeEach, describe, expect, it */

const loadSource = require('./loadSource');

const storage = new Map();
global.localStorage = {
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => { storage.set(key, value); },
};

const { getOffsetAt, readTiming, saveTiming } = loadSource('src/common/SubtitleSync/timings.ts');

const segments = [{ from: 0, rate: 1, offset: -2.5 }, { from: 120, rate: 1.001, offset: 4 }];

describe('the saved timing of a subtitle', () => {
    beforeEach(() => storage.clear());

    it('comes back for the same file and the same subtitle', () => {
        saveTiming('film', 'arabic', segments);
        expect(readTiming('film', 'arabic')).toEqual(segments);
        expect(readTiming('film', 'english')).toBeUndefined();
        expect(readTiming('episode 2', 'arabic')).toBeUndefined();
    });

    it('knows one that was right already from one that the viewer refused', () => {
        saveTiming('film', 'arabic', []);
        saveTiming('film', 'english', null);
        saveTiming('film', 'french', null);
        saveTiming('film', 'french');
        expect(readTiming('film', 'french')).toBeUndefined();
        expect(readTiming('film', 'arabic')).toEqual([]);
        expect(readTiming('film', 'english')).toBeNull();
    });

    it('keeps the newest one, and the last hundred', () => {
        for (let i = 0; i < 101; i++) saveTiming(`file ${i}`, 'arabic', segments);
        saveTiming('file 100', 'arabic', []);
        expect(readTiming('file 0', 'arabic')).toBeUndefined();
        expect(readTiming('file 1', 'arabic')).toEqual(segments);
        expect(readTiming('file 100', 'arabic')).toEqual([]);
    });

    it('survives broken saved data', () => {
        storage.set('subtitleSegments', '{not json');
        expect(readTiming('film', 'arabic')).toBeUndefined();
        storage.set('subtitleSegments', JSON.stringify([{ file: 'film', track: 'arabic', segments: [{ from: 0, rate: 'fast', offset: 1 }] }]));
        expect(readTiming('film', 'arabic')).toBeUndefined();
    });
});

describe('how much later the sync shows the lines', () => {
    it('is the offset of the part that plays', () => {
        const parts = [{ from: 0, rate: 1, offset: -0.21 }, { from: 600, rate: 1, offset: 2.5 }];
        expect(getOffsetAt(parts, 0)).toBeCloseTo(-0.21);
        expect(getOffsetAt(parts, 599.9)).toBeCloseTo(-0.21);
        expect(getOffsetAt(parts, 600)).toBeCloseTo(2.5);
    });

    it('grows with the time when the speed is another one', () => {
        const slower = [{ from: 0, rate: 1.001, offset: 0.5 }];
        const line = 2000;
        const shown = line * 1.001 + 0.5;
        expect(getOffsetAt(slower, shown)).toBeCloseTo(shown - line);
    });

    it('is nothing without a timing', () => {
        expect(getOffsetAt([], 100)).toBe(0);
    });
});
