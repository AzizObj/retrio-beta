// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it, jest */

const loadSource = require('./loadSource');

const storage = new Map([['source-choice', '{"order":"ready","quality":"8K","size":20}']]);
global.localStorage = {
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => { storage.set(key, value); },
};

const { cleanChoice, getSourceChoice, setSourceChoice, subscribeToSourceChoice } = loadSource('src/common/SourceChoice/choice.ts');

describe('how the play button chooses', () => {
    it('starts with the best quality and no limits', () => {
        expect(cleanChoice(null)).toEqual({ order: 'quality', quality: null, size: null });
        expect(cleanChoice('quality')).toEqual({ order: 'quality', quality: null, size: null });
    });

    it('leaves out what it does not know', () => {
        expect(getSourceChoice()).toEqual({ order: 'ready', quality: null, size: 20 });
        expect(cleanChoice({ order: 'random', quality: '1080p', size: 21 })).toEqual({ order: 'quality', quality: '1080p', size: null });
    });

    it('saves one change and keeps the rest', () => {
        const listener = jest.fn();
        const stop = subscribeToSourceChoice(listener);
        setSourceChoice({ quality: '1080p' });
        expect(getSourceChoice()).toEqual({ order: 'ready', quality: '1080p', size: 20 });
        expect(JSON.parse(storage.get('source-choice'))).toEqual(getSourceChoice());
        setSourceChoice({ size: null });
        expect(getSourceChoice().size).toBeNull();
        expect(listener).toHaveBeenCalledTimes(2);
        stop();
    });

    it('does not show a choice that could not be saved', () => {
        const { setItem } = global.localStorage;
        global.localStorage.setItem = () => { throw new Error('full'); };
        expect(() => setSourceChoice({ order: 'addons' })).toThrow('full');
        expect(getSourceChoice().order).toBe('ready');
        global.localStorage.setItem = setItem;
    });
});
