// Copyright (C) 2026 The Noir Authors

/* global describe, test, expect */

const loadSource = require('./loadSource');
const pickBest = loadSource('src/routes/Details/Streams/pickBest.ts').default;
const readSource = loadSource('src/routes/Details/Streams/readSource.ts').default;

const GB = 1024 ** 3;
const source = (name, description = '') => ({ name, description, url: `https://film/${encodeURIComponent(name + description)}` });
const names = (streams) => streams.map(({ name }) => name);
const ANY = { quality: null, size: null, readyFirst: true };

describe('readSource', () => {
    test('reads what the add-on wrote in its own words', () => {
        expect(readSource(source('4K', '💎 · ⚡ · 70.82 GB · 2h 31m'))).toEqual({ quality: '4K', size: 70.82 * GB, writtenSize: '70.82 GB', ready: true, release: null, upscaled: false });
        expect(readSource(source('[RD+] Torrentio 1080p', '👤 12 💾 1,4 GiB'))).toMatchObject({ quality: '1080p', size: 1.4 * GB, writtenSize: '1.4 GB', ready: true });
        expect(readSource(source('[RD download] 720p', '💾 850MB'))).toMatchObject({ quality: '720p', size: 850 * 1024 ** 2, writtenSize: '850 MB', ready: false });
        expect(readSource(source('2160p ⏳ uncached'))).toMatchObject({ quality: '4K', ready: false });
    });

    test('says nothing rather than guess', () => {
        expect(readSource(source('A film', 'from somewhere'))).toEqual({ quality: null, size: null, writtenSize: null, ready: null, release: null, upscaled: false });
    });

    test('knows what the file was made from', () => {
        const release = (description, filename) => readSource({ ...source('x', description), behaviorHints: { filename } }).release;
        expect(release('BluRay REMUX · HEVC')).toBe('BluRay Remux');
        expect(release('', 'Film.2010.1080p.BluRay.x264-GRP.mkv')).toBe('BluRay');
        expect(release('', 'Show.S01E02.2160p.AMZN.WEB-DL.DDP5.1.mkv')).toBe('WEB-DL');
        expect(release('', 'Show.S01E02.1080p.WEBRip.x265.mkv')).toBe('WEBRip');
        expect(release('', 'Show.S01E02.1080p.WEB.H264-GRP.mkv')).toBe('WEB');
        expect(release('', 'Film.2024.1080p.HDCAM.mkv')).toBe('CAM');
        expect(release('A film about a web of lies and a cam')).toBe(null);
    });

    // The words that the known add-ons write, with made-up films.
    test.each([
        ['Torrentio\n4k DV | HDR', 'Film.2021.2160p.UHD.BluRay.REMUX.mkv\n👤 42 💾 62.4 GB ⚙️ Somewhere', { quality: '4K', writtenSize: '62.4 GB', ready: null, release: 'BluRay Remux' }],
        ['[TB+] Torrentio\n1080p', 'Film.2021.1080p.WEB-DL.mkv\n👤 3 💾 7.9 GB ⚙️ Somewhere', { quality: '1080p', writtenSize: '7.9 GB', ready: true, release: 'WEB-DL' }],
        ['[RD⚡] Comet 1080p', '📄 Film.2021.1080p.BluRay.x264\n💾 12.31 GB 🔎 Somewhere', { quality: '1080p', writtenSize: '12.31 GB', ready: true, release: 'BluRay' }],
        ['[TB⬇️] Comet 2160p', '📄 Film.2021.2160p.WEB-DL\n💾 21.07 GB', { quality: '4K', writtenSize: '21.07 GB', ready: false, release: 'WEB-DL' }],
        ['MediaFusion | TB ⏳ 1080P', '📦 2.1 GB / 💾 24.6 GB', { quality: '1080p', writtenSize: '2.1 GB', ready: false }],
        ['TorBox (Instant 1080p)', 'Quality: BluRay\nSize: 14.2 GB | Source: Somewhere', { quality: '1080p', writtenSize: '14.2 GB', ready: true, release: 'BluRay' }],
        ['4K UHD', '🎥 WEB-DL 🎞️ HEVC\n❌ Not Ready (TorBox)', { quality: '4K', ready: false, release: 'WEB-DL' }],
        ['1080p', 'ᴄᴀᴄʜᴇᴅ · 1,234 MB', { quality: '1080p', writtenSize: '1234 MB', ready: true }],
    ])('reads %j', (name, description, facts) => {
        expect(readSource(source(name, description))).toMatchObject(facts);
    });

    test('is not taken in by words that only look like a fact', () => {
        expect(readSource(source('x', 'Instant.Family.2018.1080p.BluRay.mkv')).ready).toBe(null);
        expect(readSource(source('x', 'Ready.Player.One.2018.1080p.mkv')).ready).toBe(null);
        expect(readSource(source('x', '⚡ 34.5 Mbps')).ready).toBe(null);
        expect(readSource(source('x', 'not cached')).ready).toBe(false);
        expect(readSource(source('x', '720 MB')).quality).toBe(null);
        expect(readSource(source('x', 'Film.2021.1080p.UHD.BluRay.x265')).quality).toBe('1080p');
        expect(readSource(source('x', 'Film.4K.Remastered.1080p.BluRay')).quality).toBe('1080p');
        expect(readSource(source('x', 'Film.2021.1080p.WEB-DL.ts')).release).toBe('WEB-DL');
    });

    test('knows a film that was recorded in the cinema, and one that was made larger', () => {
        const read = (description) => readSource(source('x', description));
        ['Film.2024.1080p.HDTS.x264', 'Film.2024.HQCAM', 'Film 2024 CAMRip', 'Film.2024.1080p.TS.x264', 'Film.2024.TELESYNC', 'Film.2024.PreDVD.x264']
            .forEach((words) => expect(read(words).release).toBe('CAM'));
        expect(read('Film.2024.DVDSCR.x264').release).toBe('Screener');
        expect(read('Show.S01.2160p.AI.Upscaled.x265').upscaled).toBe(true);
        expect(read('Show.S01.2160p.WEB-DL.x265').upscaled).toBe(false);
    });

    test('says the size of the file and not of its folder', () => {
        const told = { ...source('x', '📦 98 GB · 💾 3.2 GB'), behaviorHints: { videoSize: 3.2 * GB } };
        expect(readSource(told).writtenSize).toBe('3.2 GB');
        expect(readSource({ ...source('x', '98 GB'), behaviorHints: { videoSize: 3.2 * GB } }).writtenSize).toBe(null);
    });

    test('takes the size the add-on gave before any words, and never a speed', () => {
        expect(readSource({ ...source('x', '3 GB'), behaviorHints: { videoSize: 5 * GB } }).size).toBe(5 * GB);
        expect(readSource(source('x', '12 MB/s · 2 GB')).size).toBe(2 * GB);
    });
});

describe('pickBest', () => {
    test('leaves a film recorded in the cinema for last, and a real picture before one made larger', () => {
        const streams = [source('4K', 'Film.HDCAM'), source('4K up', 'AI upscaled'), source('4K real'), source('480p')];
        expect(names(pickBest(streams, ANY))).toEqual(['4K real', '4K up', '480p', '4K']);
    });

    test('gives the list back as it was when nothing could be read', () => {
        const streams = [source('one'), source('two'), source('three')];
        expect(pickBest(streams, ANY)).toEqual(streams);
    });

    test('puts the best quality first, and keeps the add-on\'s order between equals', () => {
        const streams = [source('a 1080p'), source('b 4K'), source('c 1080p'), source('d 4K')];
        expect(names(pickBest(streams, ANY))).toEqual(['b 4K', 'd 4K', 'a 1080p', 'c 1080p']);
    });

    test('takes what starts at once before a better one that waits, when asked', () => {
        const streams = [source('4K ⏳'), source('1080p ⚡'), source('4K ⚡')];
        expect(names(pickBest(streams, ANY))).toEqual(['4K ⚡', '1080p ⚡', '4K ⏳']);
        expect(names(pickBest(streams, { ...ANY, readyFirst: false }))).toEqual(['4K ⚡', '4K ⏳', '1080p ⚡']);
    });

    test('keeps to the limits while something under them plays', () => {
        const streams = [source('4K', '60 GB'), source('1080p', '30 GB'), source('1080p', '8 GB'), source('720p', '2 GB')];
        expect(names(pickBest(streams, { ...ANY, quality: '1080p' }))[0]).toBe('1080p');
        expect(pickBest(streams, { ...ANY, quality: '1080p', size: 10 * GB })[0].description).toBe('8 GB');
    });

    test('still plays something when everything is over the limits', () => {
        const streams = [source('4K', '60 GB'), source('4K', '80 GB')];
        expect(pickBest(streams, { ...ANY, quality: '720p', size: GB })).toHaveLength(2);
        expect(pickBest(streams, { ...ANY, quality: '720p', size: GB })[0].description).toBe('60 GB');
    });

    test('does not punish a source for a size or a quality it did not tell', () => {
        const streams = [source('unknown'), source('1080p', '30 GB')];
        expect(names(pickBest(streams, { ...ANY, size: 10 * GB }))).toEqual(['unknown', '1080p']);
    });
});
