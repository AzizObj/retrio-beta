// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, it, expect, jest */

const loadSource = require('./loadSource');

const { askForSources, chooseNext, findNewLink, replaceStream } = loadSource('src/routes/Player/newLink.ts');

const request = { base: 'https://addon.example/key/manifest.json', path: { resource: 'stream', type: 'series', id: 'tt1:1:2', extra: [] } };
const source = (link, filename, more = {}) => ({ name: 'Add-on', title: filename, url: `https://files.example/${link}`, behaviorHints: { filename }, ...more });
const stopped = { name: 'Add-on', description: 'a.mkv', url: 'https://files.example/old', behaviorHints: { filename: 'a.mkv' } };

describe('a new link for a source whose old one ran out', () => {
    let answer;
    let status;

    beforeEach(() => {
        global.fetch = jest.fn(async () => ({ ok: status === 200, status, json: async () => answer }));
        status = 200;
    });

    afterEach(() => {
        delete global.fetch;
    });

    const ask = async (base = request.base) => findNewLink(stopped, await askForSources({ ...request, base }, true, new AbortController().signal));

    it('comes from the add-on that gave the old one, and never from an answer of before', async () => {
        answer = { streams: [source('b', 'b.mkv'), source('new', 'a.mkv')] };
        expect((await ask()).url).toBe('https://files.example/new');
        const [url, { cache }] = global.fetch.mock.calls[0];
        expect(url).toBe('https://addon.example/key/stream/series/tt1%3A1%3A2.json');
        expect(cache).toBe('reload');
    });

    it('is none when the add-on still gives the one that stopped', async () => {
        answer = { streams: [source('old', 'a.mkv'), source('b', 'b.mkv')] };
        expect(await ask()).toBeNull();
    });

    it('is none when the add-on has nothing like it any more', async () => {
        answer = { streams: [source('b', 'b.mkv', { name: 'Other' }), null, { infoHash: 'a'.repeat(40), behaviorHints: { filename: 'a.mkv' } }] };
        expect(await ask()).toBeNull();
        answer = {};
        expect(await ask()).toBeNull();
    });

    it('is not asked for anywhere but on the internet', async () => {
        expect(await ask('stremio://addon/manifest.json')).toBeNull();
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('may come from an answer of before as long as no link can have run out', async () => {
        answer = { streams: [source('b', 'b.mkv'), null, 'nothing'] };
        expect(await askForSources(request, false, new AbortController().signal)).toEqual([source('b', 'b.mkv')]);
        expect(global.fetch.mock.calls[0][1].cache).toBe('default');
    });

    it('plays at the same address otherwise', () => {
        expect(replaceStream('/player/old%2F1/https%3A%2F%2Fa/meta/series/tt1/tt1%3A1%3A2', 'n/e$&w+=')).toBe('/player/n%2Fe%24%26w%2B%3D/https%3A%2F%2Fa/meta/series/tt1/tt1%3A1%3A2');
        expect(replaceStream('/player/old', 'new')).toBe('/player/new');
    });
});

describe('what goes on when a source stopped', () => {
    const film = (link, filename, quality) => ({ name: `Add-on ${quality}`, description: filename, url: `https://files.example/${link}`, behaviorHints: { filename } });
    const chosen = film('old', 'a.1080p.mkv', '1080p');
    const newLink = film('new', 'a.1080p.mkv', '1080p');
    const alike = film('alike', 'b.1080p.mkv', '1080p');
    const smaller = film('smaller', 'c.720p.mkv', '720p');
    const fresh = { canBeOld: false, tried: [] };

    it('is a new link to the same source when the old one can have run out', () => {
        expect(chooseNext(chosen, [alike, newLink], { canBeOld: true, tried: [] })).toBe(newLink);
    });

    it('is the next source like it when the source itself is gone', () => {
        expect(chooseNext(chosen, [chosen, smaller, alike], fresh)).toBe(alike);
        expect(chooseNext(chosen, [smaller, alike], { canBeOld: true, tried: [] })).toBe(alike);
    });

    it('is the same film with the same picture, also when an add-on has one group for all that it gives', () => {
        const inGroup = (stream, description) => ({ ...stream, description, behaviorHints: { ...stream.behaviorHints, bingeGroup: 'all' } });
        const stopped = inGroup(film('old', 'a.720p.mkv', '720p'), '90 min');
        const better = inGroup(film('better', 'b.2160p.mkv', '4K'), '90 min');
        const longer = inGroup(film('longer', 'c.720p.mkv', '720p'), '120 min');
        const same = inGroup(film('same', 'd.720p.mkv', '720p'), '90 min');
        [true, false].forEach((canBeOld) => {
            expect(chooseNext(stopped, [better, longer], { canBeOld, tried: [] })).toBe(null);
            expect(chooseNext(stopped, [better, longer, same], { canBeOld, tried: [] })).toBe(same);
        });
    });

    it('is never a better picture that has the same name of a file', () => {
        const stopped = film('old', 'movie.mkv', '720p');
        const better = film('better', 'movie.mkv', '2160p');
        [true, false].forEach((canBeOld) => expect(chooseNext(stopped, [better], { canBeOld, tried: [] })).toBe(null));
    });

    it('is never one that stopped before', () => {
        expect(chooseNext(alike, [chosen, alike, newLink], { canBeOld: false, tried: [chosen.url] })).toBe(newLink);
    });

    it('is the nearest lesser picture when no other source has the same one', () => {
        const smallest = film('smallest', 'd.480p.mkv', '480p');
        expect(chooseNext(chosen, [chosen, smallest, smaller], fresh)).toBe(smaller);
        expect(chooseNext(chosen, [smallest, smaller, alike], fresh)).toBe(alike);
    });

    it('is never a better picture, nor one that nobody knows', () => {
        const bigger = film('bigger', 'e.2160p.mkv', '4K');
        const unknown = film('unknown', 'f.mkv', '');
        expect(chooseNext(chosen, [chosen, bigger, unknown], fresh)).toBeNull();
        expect(chooseNext(unknown, [bigger, chosen], fresh)).toBeNull();
    });

    it('is nothing after three sources stopped one after the other', () => {
        expect(chooseNext(chosen, [alike], { canBeOld: false, tried: ['one'] })).toBe(alike);
        expect(chooseNext(chosen, [alike], { canBeOld: false, tried: ['one', 'two'] })).toBeNull();
    });
});

describe('an add-on that answers anything', () => {
    let answer;
    let status;
    const ask = () => askForSources(request, true, new AbortController().signal);

    beforeEach(() => {
        global.fetch = jest.fn(async () => ({ ok: status === 200, status, json: async () => answer }));
        status = 200;
    });

    afterEach(() => {
        delete global.fetch;
    });

    it('has no sources when it says that it failed', async () => {
        status = 500;
        answer = { streams: [source('new', 'a.mkv')] };
        expect(await ask()).toEqual([]);
    });

    it('has no sources when its answer is not a list of them', async () => {
        for (const wrong of [null, {}, { streams: {} }, { streams: 'none' }, { streams: null }]) {
            answer = wrong;
            expect(await ask()).toEqual([]);
        }
    });

    it('has only the sources among what it lists', async () => {
        answer = { streams: [null, 'a', 7, source('new', 'a.mkv')] };
        expect((await ask()).map(({ url }) => url)).toEqual(['https://files.example/new']);
    });
});

describe('a new link among what the add-on has', () => {
    it('is never a link that stopped before', () => {
        const again = source('again', 'a.mkv');
        expect(findNewLink(stopped, [again], ['https://files.example/again'])).toBe(null);
        expect(findNewLink(stopped, [again], [])).toBe(again);
    });

    it('is never a torrent in the place of a link, whatever name it has', () => {
        const magnet = { ...source('x', 'a.mkv'), url: 'magnet:?xt=urn:btih:abcdef' };
        const torrent = { ...source('y', 'a.mkv'), infoHash: 'abcdef' };
        expect(findNewLink(stopped, [magnet, torrent], [])).toBe(null);
    });
});
