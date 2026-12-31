// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */

const loadSource = require('./loadSource');
const { default: joinResults } = loadSource('src/routes/Search/Find/joinResults.ts');
const { default: closeWords, distance } = loadSource('src/routes/Search/Find/closeWords.ts');
const { default: lastSearches } = loadSource('src/routes/Search/Find/lastSearches.ts');

const title = (name, type = 'movie', id = `${type}:${name}`) => ({ id, type, name });
const ready = (name, ...items) => ({ name, content: { type: 'Ready', content: items } });
const waiting = { name: 'Slow', content: { type: 'Loading' } };
const names = (results) => results.map(({ item }) => item.name);

describe('the results of a search', () => {
    it('puts the exact name first, then the names that start with the word, then the order of the add-ons', () => {
        const results = joinResults([], [ready('Films', title('Salt Light'), title('Light Years'), title('Light'), title('Narrow Light'))], 'light', false);
        expect(names(results)).toEqual(['Light', 'Light Years', 'Salt Light', 'Narrow Light']);
    });

    it('shows a title once, and the first answer stays', () => {
        const results = joinResults([], [ready('One', title('Dune', 'movie', 'tt1')), ready('Two', title('Dune again', 'movie', 'tt1'), title('Dune', 'series', 'tt1'))], 'dune', false);
        expect(results.map(({ key }) => key)).toEqual(['movie/tt1', 'series/tt1']);
        expect(names(results)).toEqual(['Dune', 'Dune']);
    });

    it('puts late results under the ones on screen', () => {
        const first = joinResults([], [ready('One', title('Salt Light')), waiting], 'light', false);
        const later = joinResults(first, [ready('One', title('Salt Light')), ready('Two', title('Light Years'))], 'light', false);
        expect(names(later)).toEqual(['Salt Light', 'Light Years']);
    });

    it('takes a late exact name to the top only while nobody moved in the list', () => {
        const answers = [ready('One', title('Salt Light')), ready('Two', title('Light'))];
        const first = joinResults([], [answers[0], waiting], 'light', false);
        expect(names(joinResults(first, answers, 'light', false))).toEqual(['Light', 'Salt Light']);
        expect(names(joinResults(first, answers, 'light', true))).toEqual(['Salt Light', 'Light']);
    });

    it('orders the exact names as the add-ons do, whoever answers first', () => {
        const answers = [ready('One', title('Dune'), title('Dune: Part Two')), ready('Two', title('Dune', 'series'))];
        const first = joinResults([], [waiting, answers[1]], 'dune', false);
        expect(joinResults(first, answers, 'dune', false).map(({ item }) => `${item.type} ${item.name}`)).toEqual(['movie Dune', 'series Dune', 'movie Dune: Part Two']);
    });

    it('keeps other kinds for the end, each list under its name', () => {
        const channels = ready('Channels', title('Light TV', 'channel'), title('Light News', 'channel'));
        expect(names(joinResults([], [channels, ready('One', title('Light')), waiting], 'light', false))).toEqual(['Light']);
        const all = joinResults([], [channels, ready('One', title('Light'))], 'light', false);
        expect(all.map(({ heading }) => heading)).toEqual([null, 'Channels', null]);
    });

    it('takes the news of a title that is already there', () => {
        const first = joinResults([], [ready('One', title('Dune'))], 'dune', false);
        const later = joinResults(first, [ready('One', { ...title('Dune'), inLibrary: true })], 'dune', false);
        expect(later[0].item.inLibrary).toBe(true);
    });
});

describe('close words', () => {
    it('counts the letters between two words', () => {
        expect(distance('carraige', 'carriage')).toBe(1);
        expect(distance('light', 'night')).toBe(1);
        expect(distance('', 'abc')).toBe(3);
    });

    it('gives the words that are one or two letters away, and not the word itself', () => {
        expect(closeWords('carraige', ['marriage', 'carriage', 'Carriage', 'carraige', 'cabbage patch'])).toEqual(['carriage', 'marriage']);
        expect(closeWords('dine', ['dune', 'dunes', 'dawn'])).toEqual(['dune']);
        expect(closeWords('xyz', [])).toEqual([]);
    });
});

describe('the last searches', () => {
    it('leaves out the start of a newer word', () => {
        const items = ['dune', 'du', 'salt', 'dun', 'Sal', 'du bois'].map((query) => ({ query }));
        expect(lastSearches(items).map(({ query }) => query)).toEqual(['dune', 'salt', 'du bois']);
    });
});
