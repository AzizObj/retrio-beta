// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */

const loadSource = require('./loadSource');

const { MOST, getSuggestions } = loadSource('src/routes/Board/Spotlight/suggestions.ts');

const film = (id, more) => ({ type: 'movie', id, background: `https://pictures/${id}`, watched: false, ...more });
const ids = (items) => items.map(({ id }) => id);
const NONE = new Set();

describe('what the top of Home suggests', () => {
    it('takes one title of each list in turn', () => {
        expect(ids(getSuggestions([], [[film('a1'), film('a2')], [film('b1'), film('b2')]], NONE))).toEqual(['a1', 'b1', 'a2', 'b2']);
    });

    it('takes the lists that the person chose before any other', () => {
        expect(ids(getSuggestions([film('mine')], [[film('a1')]], NONE))).toEqual(['mine']);
    });

    it('goes on to the lists of the page when nothing of the chosen ones is left', () => {
        expect(ids(getSuggestions([film('seen', { watched: true })], [[film('a1')]], NONE))).toEqual(['a1']);
    });

    it('never suggests what was started or watched, and no title twice', () => {
        const lists = [[film('started'), film('a')], [film('a'), film('seen', { watched: true })]];
        expect(ids(getSuggestions([], lists, new Set(['started'])))).toEqual(['a']);
    });

    it('shows a title without a wide picture only when there is no other', () => {
        const bare = film('bare', { background: null });
        expect(ids(getSuggestions([], [[bare, film('a')]], NONE))).toEqual(['a']);
        expect(ids(getSuggestions([], [[bare]], NONE))).toEqual(['bare']);
        expect(ids(getSuggestions([bare], [[film('a')]], NONE))).toEqual(['bare']);
    });

    it('stops at the most that has a key', () => {
        expect(getSuggestions([], [Array.from({ length: 30 }, (_, index) => film(String(index)))], NONE)).toHaveLength(MOST);
    });

    it('suggests nothing without lists', () => {
        expect(getSuggestions([], [], NONE)).toEqual([]);
    });
});
