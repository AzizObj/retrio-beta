// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

describe('a month without episodes', () => {
    const KEY = { title: 'FILMS_NEED_KEY' };
    const read = (metaItems, { episodes = [], needsKey = false } = {}) => {
        const asked = [];
        const { default: getProblem } = loadSource('src/routes/Calendar/useCalendarProblem.ts', {
            'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
            'stremio/common/Films': { useFilmsProblem: (isMissing) => isMissing && needsKey ? KEY : null },
            'stremio/common/useSecondChance': (hasFailed) => { asked.push(hasFailed); },
        });
        return [getProblem({ items: [{ items: episodes }], metaItems }, () => undefined)?.title ?? null, asked[0]];
    };
    const [away, empty, ready] = [{ type: 'Err', content: { type: 'Env' } }, { type: 'Err', content: 'EmptyContent' }, { type: 'Ready' }];

    it('is quiet when everybody answered, also with nothing', () => {
        for (const answers of [[], [empty], [{ type: 'Err', content: { type: 'EmptyContent' } }], [ready, empty], [away, { type: 'Loading' }]]) expect(read(answers)).toEqual([null, false]);
        expect(read([away, ready], { episodes: [{}] })).toEqual([null, false]);
    });

    it('says that somebody did not answer, and asks once more', () => {
        for (const answers of [[away], [away, empty], [ready, away]]) expect(read(answers)).toEqual(['SEARCH_NO_ANSWER', true]);
        expect(read([away], { needsKey: true })).toEqual(['FILMS_NEED_KEY', false]);
    });
});
