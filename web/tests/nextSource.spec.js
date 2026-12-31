// Copyright (C) 2026 The Noir Authors

/* global describe, test, expect */

const loadSource = require('./loadSource');
const { getCut, getKey, getLength, isSameLength, listNextSources } = loadSource('src/routes/Player/nextSource.ts');

const link = (name, more) => ({ name, description: name, url: `https://film/${encodeURIComponent(name)}`, ...more });
const file = (filename, more) => link(filename, { behaviorHints: { filename }, ...more });
const names = (sources) => sources.map(({ name }) => name);

describe('the cut of a film', () => {
    test('is read from the name of the file and from the words of the add-on', () => {
        expect(getCut(file('Film.2001.EXTENDED.1080p.BluRay.mkv'))).toBe('extended');
        expect(getCut(link('4K', { description: 'Film 2001 Director\'s Cut\n40 GB' }))).toBe('director');
        expect(getCut(file('Film.2001.Directors.Cut.mkv'))).toBe('director');
        expect(getCut(file('Film.2001.UNRATED.mkv'))).toBe('unrated');
        expect(getCut(file('Film.2001.Extended.Unrated.mkv'))).toBe('extended unrated');
        // Decorated letters are read too.
        expect(getCut(link('ᴇxᴛᴇɴᴅᴇᴅ', {}))).toBe('extended');
        // And a name whose words are joined with a line under them.
        expect(getCut(file('Film_2001_EXTENDED_1080p.mkv'))).toBe('extended');
        expect(getCut(file('Film_2001_Directors_Cut.mkv'))).toBe('director');
    });

    test('is the usual one when nothing says otherwise', () => {
        expect(getCut(file('Film.2001.1080p.BluRay.mkv'))).toBe('');
        expect(getCut(file('Film.2001.Theatrical.Cut.1080p.mkv'))).toBe('');
    });
});

describe('the length that an add-on writes', () => {
    test('is read in hours and minutes', () => {
        expect(getLength(link('a', { description: 'BluRay REMUX\n7.81 GB · 39m' }))).toBe(39 * 60000);
        expect(getLength(link('a', { description: '⏱ 1h 52m · 12 GB' }))).toBe(112 * 60000);
        expect(getLength(link('a', { description: '2h03m' }))).toBe(123 * 60000);
        expect(getLength(link('a', { description: '1:52:10' }))).toBe(112 * 60000 + 10000);
        expect(getLength(link('a', { description: '112 Min' }))).toBe(112 * 60000);
        expect(getLength(link('a', { description: 'Film_2001_1h52m_1080p' }))).toBe(112 * 60000);
        // Some add-ons write in both places.
        expect(getLength(link('a', { description: 'Cached · 12 GB', title: 'Film 2001 1h 52m' }))).toBe(112 * 60000);
    });

    test('is not a size, a speed or a year', () => {
        expect(getLength(link('a', { description: '800MB · 40 Mbps · 2001 · 1080p · 10bit · 5.1' }))).toBe(null);
        expect(getLength(link('a', { description: '700M · 1.4G' }))).toBe(null);
        expect(getLength(link('a', {}))).toBe(null);
    });

    test('is the same within a minute and a half', () => {
        expect(isSameLength(112 * 60000, 113 * 60000)).toBe(true);
        expect(isSameLength(112 * 60000, 115 * 60000)).toBe(false);
        // Nobody can tell without both.
        expect(isSameLength(null, 115 * 60000)).toBe(true);
    });
});

describe('the source that follows one that stopped', () => {
    const stopped = file('Film.2001.1080p.BluRay.x264-GRP.mkv', { behaviorHints: { filename: 'Film.2001.1080p.BluRay.x264-GRP.mkv', bingeGroup: 'debrid|1080p' } });

    test('is the same file from somebody else first, then its group, then its quality', () => {
        const other = link('Film 2001 720p WEB');
        const quality = link('Film 2001 1080p WEB');
        const group = link('Film 2001 1080p BluRay', { behaviorHints: { bingeGroup: 'debrid|1080p' } });
        const same = file('Film.2001.1080p.BluRay.x264-GRP.mkv', { url: 'https://other/host' });
        expect(names(listNextSources(stopped, [other, quality, group, same], []))).toEqual([same.name, group.name, quality.name, other.name]);
    });

    test('keeps the order of the add-on among those that are alike', () => {
        const first = link('Film 2001 1080p WEB one');
        const second = link('Film 2001 1080p WEB two');
        expect(names(listNextSources(stopped, [first, second], []))).toEqual([first.name, second.name]);
    });

    test('is never the one that stopped, one that was tried, or a link to another app', () => {
        const tried = link('Film 2001 1080p tried');
        const website = link('Film 2001 1080p website', { externalUrl: 'https://a.example' });
        const noLink = { name: 'Film 2001 1080p nothing', description: 'nothing' };
        const good = link('Film 2001 1080p good');
        expect(names(listNextSources(stopped, [stopped, { ...stopped }, tried, website, noLink, good], [tried.url]))).toEqual([good.name]);
    });

    test('is never another cut of the film', () => {
        const extended = file('Film.2001.EXTENDED.1080p.BluRay.mkv');
        const good = link('Film 2001 1080p good');
        expect(names(listNextSources(stopped, [extended, good], []))).toEqual([good.name]);
        expect(names(listNextSources(extended, [stopped, good, extended, file('Film.2001.Extended.2160p.mkv')], []))).toEqual(['Film.2001.Extended.2160p.mkv']);
    });

    test('is never a film of another length', () => {
        const long = link('Film 2001 1080p long', { description: '12 GB · 2h 10m' });
        const same = link('Film 2001 1080p same', { description: '9 GB · 1h 53m' });
        const unknown = link('Film 2001 1080p unknown');
        const from = { ...stopped, description: '10 GB · 1h 52m' };
        expect(names(listNextSources(from, [long, same, unknown], []))).toEqual([same.name, unknown.name]);
        // Whatever begins from the start may have any length.
        expect(names(listNextSources(from, [long, same], [], true))).toEqual([long.name, same.name]);
    });

    test('is never a torrent for a link, because a torrent shows the address of the person', () => {
        const torrent = { name: 'Film 2001 1080p torrent', description: 'torrent', infoHash: 'abc', fileIdx: 1 };
        const magnet = link('Film 2001 1080p magnet', { url: 'magnet:?xt=urn:btih:abc' });
        const good = link('Film 2001 1080p good');
        expect(names(listNextSources(stopped, [torrent, magnet, good], []))).toEqual([good.name]);
        expect(names(listNextSources(torrent, [good, magnet], []))).toEqual([magnet.name]);
    });

    test('is not the same torrent again from another add-on', () => {
        const torrent = { name: 'Film 2001 1080p', description: 'torrent', infoHash: 'abc', fileIdx: 1 };
        const again = { name: 'Film 2001 1080p again', description: 'torrent', infoHash: 'abc', fileIdx: 1 };
        const other = { name: 'Film 2001 1080p other', description: 'torrent', infoHash: 'def', fileIdx: 0 };
        expect(names(listNextSources(torrent, [again, other], []))).toEqual([other.name]);
    });
});

describe('what tells a source from another', () => {
    test('is its address, or its torrent however an add-on writes it', () => {
        expect(getKey({ name: 'a', url: 'https://film/a' })).toBe('https://film/a');
        expect(getKey({ name: 'a', infoHash: 'ABCDEF', fileIdx: 2 })).toBe(getKey({ name: 'b', infoHash: 'abcdef', fileIdx: 2 }));
        expect(getKey({ name: 'a', infoHash: 'abcdef', fileIdx: 1 })).not.toBe(getKey({ name: 'a', infoHash: 'abcdef', fileIdx: 2 }));
    });

    test('is nothing for a source that plays nothing here', () => {
        expect(getKey({ name: 'a', externalUrl: 'https://site' })).toBe(null);
        expect(getKey({ name: 'a', url: '' })).toBe(null);
        expect(getKey({ name: 'a', url: '   ' })).toBe(null);
        expect(getKey({ name: 'a', infoHash: '' })).toBe(null);
        expect(getKey({ name: 'a' })).toBe(null);
    });

    test('never lets a torrent follow a link, however its address is written', () => {
        const stopped = link('Film 2001 1080p WEB');
        const magnet = link('Film 2001 1080p WEB', { url: 'MAGNET:?xt=urn:btih:abcdef' });
        const spaced = link('Film 2001 1080p WEB', { url: ' magnet:?xt=urn:btih:abcdef' });
        const other = link('Film 2001 1080p WEB', { url: 'https://other/host' });
        expect(listNextSources(stopped, [magnet, spaced, other], [])).toEqual([other]);
    });

    test('never takes a source without an address', () => {
        const stopped = link('Film 2001 1080p WEB');
        expect(listNextSources(stopped, [link('Film 2001 1080p WEB', { url: '' })], [])).toEqual([]);
    });
});
