// Copyright (C) 2026 The Noir Authors

/* global describe, test, expect */

const loadSource = require('./loadSource');
const { chooseSource } = loadSource('src/routes/Details/chooseSource.ts');

const LOADING = { type: 'Loading' };
const FAILED = { type: 'Err', content: 'gone' };
const ready = (...streams) => ({ type: 'Ready', content: streams });
const addons = (...contents) => contents.map((content, index) => ({ addon: { transportUrl: `https://${index}` }, content }));

const source = (name, more) => ({ name, description: name, url: `https://film/${name}`, ...more });
const website = source('website', { externalUrl: 'https://a.example' });
const file = (filename, more) => source(filename, { behaviorHints: { filename }, ...more });

const choose = (resources, wish) => {
    const { stream, isSame, waits } = chooseSource(resources, { saved: null, savedAddon: null, hasSavedLink: false, isLate: false, ranking: null, isRankingLate: false, isBroken: () => false, ...wish });
    return waits ? 'waits' : stream === null ? 'nothing' : `${isSame ? 'same' : 'best'} ${stream.name}`;
};

describe('the source behind the play button', () => {
    const saved = file('film.mkv');
    const last = { saved, savedAddon: 'https://1', hasSavedLink: true };

    test('goes on with the source of the last time as soon as it is there', () => {
        const fresh = file('film.mkv', { url: 'https://film/new' });
        expect(choose(addons(LOADING, ready(source('other'), fresh), LOADING), last)).toBe('same film.mkv');
        // Another add-on has the same file.
        expect(choose(addons(ready(fresh), LOADING, LOADING), last)).toBe('same film.mkv');
        expect(choose(addons(LOADING, ready(source('known', { lastUsed: true }))), { ...last, saved: null })).toBe('same known');
    });

    test('gives its own add-on the time to bring something like it', () => {
        const saved = source('old', { behaviorHints: { bingeGroup: 'group' } });
        const similar = source('similar', { behaviorHints: { bingeGroup: 'group' } });
        const wish = { ...last, saved };
        expect(choose(addons(ready(similar), LOADING, LOADING), wish)).toBe('waits');
        expect(choose(addons(ready(similar), FAILED, LOADING), wish)).toBe('same similar');
        expect(choose(addons(LOADING, ready(similar), LOADING), wish)).toBe('same similar');
        expect(choose(addons(ready(similar), LOADING, LOADING), { ...wish, isLate: true })).toBe('same similar');
    });

    test('falls back to the saved link, when the others had their time', () => {
        const other = ready(source('other'));
        expect(choose(addons(other, other, LOADING), last)).toBe('waits');
        expect(choose(addons(other, other, other), last)).toBe('nothing');
        expect(choose(addons(other, other, LOADING), { ...last, isLate: true })).toBe('nothing');
        // Nobody can read the link, but the player still may.
        expect(choose(addons(other, LOADING), { ...last, saved: null })).toBe('waits');
        expect(choose(addons(other, other), { ...last, saved: null })).toBe('nothing');
    });

    test('takes the best source without a saved place', () => {
        expect(choose(addons(ready(website, source('first'), source('second')), LOADING))).toBe('best first');
        expect(choose(addons(ready(), FAILED, ready(source('third')), LOADING))).toBe('best third');
        // One above it can still be better, but not forever.
        expect(choose(addons(LOADING, ready(source('second'))))).toBe('waits');
        expect(choose(addons(LOADING, ready(source('second'))), { isLate: true })).toBe('best second');
    });

    test('opens another website only when nothing else can come', () => {
        expect(choose(addons(ready(website), LOADING))).toBe('waits');
        expect(choose(addons(ready(website), ready()))).toBe('best website');
        expect(choose(addons(ready(website), LOADING), { isLate: true })).toBe('best website');
    });

    test('waits for the first answer, however late it is', () => {
        const late = { isLate: true };
        expect(choose(addons(LOADING, FAILED), late)).toBe('waits');
        expect(choose(addons(ready(), FAILED), late)).toBe('nothing');
        expect(choose([], late)).toBe('nothing');
    });

    test('plays the source of the last time rather than the best, once its add-on has answered', () => {
        const known = { saved, savedAddon: 'https://1' };
        expect(choose(addons(ready(source('first')), LOADING), known)).toBe('waits');
        expect(choose(addons(ready(source('first')), ready(saved)), known)).toBe('same film.mkv');
        expect(choose(addons(ready(source('first')), ready()), known)).toBe('best first');
    });

    test('does not start a source again that has just stopped', () => {
        const isBroken = ({ name }) => name.startsWith('gone');
        const gone = source('gone', { lastUsed: true });
        expect(choose(addons(ready(gone, source('good'))), { isBroken })).toBe('best good');
        expect(choose(addons(ready(gone), LOADING), { isBroken })).toBe('waits');
        // Nothing else is left, so it gets another try.
        expect(choose(addons(ready(gone, website)), { isBroken })).toBe('same gone');
        expect(choose(addons(ready(source('gone 2')), LOADING), { isBroken, isLate: true })).toBe('best gone 2');
    });

    test('plays the best quality of all the add-ons, when the app ranks them', () => {
        const ranking = { quality: null, size: null, readyFirst: false };
        const [full, sharp, sharper] = [source('film 720p'), source('film 1080p'), source('film 4K')];
        expect(choose(addons(ready(full), ready(sharp)), { ranking })).toBe('best film 1080p');
        // A better one can still come, but only for as long as it is worth the wait.
        expect(choose(addons(ready(sharp), LOADING), { ranking })).toBe('waits');
        expect(choose(addons(ready(sharp), LOADING), { ranking, isRankingLate: true })).toBe('best film 1080p');
        // Nothing is better than this one, unless it stands above it.
        expect(choose(addons(ready(sharper), LOADING), { ranking })).toBe('best film 4K');
        expect(choose(addons(LOADING, ready(sharper)), { ranking })).toBe('waits');
        expect(choose(addons(ready(sharp), LOADING), { ranking: { ...ranking, quality: '1080p' } })).toBe('best film 1080p');
        expect(choose(addons(ready(sharper), ready(sharp)), { ranking: { ...ranking, quality: '1080p' } })).toBe('best film 1080p');
        expect(choose(addons(ready(website), ready()), { ranking })).toBe('best website');
        expect(choose(addons(ready(), LOADING), { ranking, isLate: true, isRankingLate: true })).toBe('waits');
    });

    test('takes the best source when the next episode has a link that nobody has any more', () => {
        const next = { saved, savedAddon: 'https://1' };
        expect(choose(addons(ready(source('first')), LOADING), next)).toBe('waits');
        expect(choose(addons(ready(source('first')), ready(), LOADING), next)).toBe('best first');
    });
});
