// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it, jest */

const loadSource = require('./loadSource');

const storage = new Map();
global.localStorage = {
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => { storage.set(key, value); },
};

const { EXTRAS, cleanExtras, isExtraOn, setExtra, subscribeToExtras } = loadSource('src/common/PlayerExtras/extras.ts');

const getOn = () => EXTRAS.filter(isExtraOn);

describe('what the player does by itself', () => {
    it('is on at first, and only the jump over an intro waits for somebody who wants it', () => {
        expect(getOn()).toEqual(['subtitleSync', 'seekPictures']);
    });

    it('remembers what was changed, and tells whoever shows it', () => {
        const listener = jest.fn();
        const unsubscribe = subscribeToExtras(listener);
        setExtra('seekPictures', false);
        setExtra('subtitleSync', false);
        expect(getOn()).toEqual([]);
        setExtra('subtitleSync', true);
        setExtra('autoSkip', true);
        expect(getOn()).toEqual(['subtitleSync', 'autoSkip']);
        expect(JSON.parse(storage.get('player-extras-off'))).toEqual(['seekPictures', 'autoSkip']);
        setExtra('autoSkip', false);
        expect(getOn()).toEqual(['subtitleSync']);
        expect(listener).toHaveBeenCalledTimes(5);
        unsubscribe();
    });

    it('leaves out everything else that is stored', () => {
        expect(cleanExtras(['seekPictures', 'other', 5])).toEqual(['seekPictures']);
        expect(cleanExtras({ seekPictures: true })).toEqual([]);
        expect(cleanExtras(null)).toEqual([]);
    });
});
