// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect, beforeEach, afterEach, jest */

const loadSource = require('./loadSource');
// Nobody has a note about whose films they are.
global.localStorage ??= { getItem: () => null };
const { default: describeDownload, chooseShown, getReels } = loadSource('src/routes/Downloads/describe.ts');
const { default: askForFilm, chooseSubtitles, getDownloadLink, toFilm } = loadSource('src/common/Downloads/askForFilm.ts');
const { connectDownloads, getDownloads, pauseDownload, refreshDownloads, setDownloadsAccount } = loadSource('src/common/Downloads/engine.ts');
const { findKept, getDownloadId, isKeptLink, toPlayerLink, toStream } = loadSource('src/common/Downloads/links.ts');
const { toSubtitle } = loadSource('src/common/Subtitles/index.ts');
const { formatSize, formatSizes } = loadSource('src/common/format.ts');

const GIGABYTE = 1024 ** 3;
const BASE = 'http://127.0.0.1:11470/';
const LINK = 'https://example.org/play/secret/The.Film.2020.mkv?token=1&part=2';
const FILM = toFilm({ id: 'tt1', type: 'movie', name: 'The Film', poster: 'https://example.org/poster.jpg' });
const EPISODE = toFilm({ id: 'tt2', type: 'series', name: 'The Series' }, { id: 'tt2:1:3', season: 1, episode: 3 });
const STREAM = { name: 'An add-on', description: '1080p', url: LINK, behaviorHints: { filename: 'The.Film.2020.mkv', bingeGroup: 'a' } };

const download = (values = {}) => ({
    id: '0123456789abcdef', about: { film: FILM, stream: { name: 'An add-on', description: '1080p', behaviorHints: STREAM.behaviorHints } }, added: 1, state: 'running',
    size: 5.6 * GIGABYTE, done: 3.5 * GIGABYTE, speed: 12 * 1024 ** 2, stalled: false, pictures: [], subtitles: [], ...values,
});

const answer = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });

describe('the engine that keeps the films', () => {
    let asked;
    const engine = (films) => {
        global.fetch = jest.fn(async (url, { body }) => {
            asked.push([url, JSON.parse(body)]);
            return url.endsWith('/saved/list') ? answer({ films, room: 5 }) : answer({});
        });
    };

    beforeEach(() => {
        asked = [];
    });

    afterEach(() => {
        connectDownloads(null);
        delete global.fetch;
    });

    it('is asked for the films of one account', async () => {
        engine([download()]);
        connectDownloads(BASE);
        expect(await refreshDownloads()).toBe(true);
        expect(getDownloads()).toMatchObject({ base: BASE, films: [{ id: '0123456789abcdef' }] });
        setDownloadsAccount('one');
        expect(getDownloads().films).toEqual([]);
        await pauseDownload('0123456789abcdef');
        expect(asked.map(([url, body]) => [new URL(url).pathname, body])).toEqual([
            ['/saved/list', { owner: 'guest' }], ['/saved/list', { owner: 'one' }], ['/saved/pause', { id: '0123456789abcdef' }], ['/saved/list', { owner: 'one' }],
        ]);
        setDownloadsAccount(null);
    });

    it('is heard also when it answers slower than it is asked', async () => {
        connectDownloads(BASE);
        const answers = [];
        global.fetch = () => new Promise((resolve) => answers.push((state) => resolve(answer({ films: [download({ state })], room: 5 }))));
        const questions = [refreshDownloads(), refreshDownloads(), refreshDownloads()];
        answers[0]('running');
        await questions[0];
        expect(getDownloads().films[0].state).toBe('running');
        answers[2]('failed');
        await questions[2];
        answers[1]('running');
        await questions[1];
        expect(getDownloads().films[0].state).toBe('failed');
    });

    it('says nothing about the account before', async () => {
        connectDownloads(BASE);
        const answers = [];
        global.fetch = () => new Promise((resolve) => answers.push(() => resolve(answer({ films: [download()], room: 5 }))));
        const question = refreshDownloads();
        setDownloadsAccount('one');
        answers[0]();
        await question;
        expect(getDownloads()).toBe(null);
        setDownloadsAccount(null);
    });

    it('is only the one on this computer', async () => {
        engine([download()]);
        for (const base of [null, 'https://example.org/', 'http://192.168.1.5:11470/', 'no address']) {
            connectDownloads(base);
            await refreshDownloads();
            expect(getDownloads()).toBe(null);
        }
        expect(asked).toEqual([]);
    });

    it('is not there when it does not answer, or knows nothing of films', async () => {
        connectDownloads(BASE);
        global.fetch = async () => answer({}, 404);
        expect(await refreshDownloads()).toBe(false);
        expect(getDownloads()).toBe(null);
        global.fetch = async () => answer({ settings: 1 });
        expect(await refreshDownloads()).toBe(true);
        expect(getDownloads()).toBe(null);
        // What cannot be done now does not break the page.
        global.fetch = async () => {
            throw new Error('offline');
        };
        await pauseDownload('1');
    });
});

describe('what a film needs without the internet', () => {
    const ADDONS = [
        { transportUrl: 'https://words.example/manifest.json', manifest: { types: ['movie'], resources: ['meta'] } },
        { transportUrl: 'https://subs.example/key/manifest.json', manifest: { types: ['movie'], resources: ['subtitles'] } },
        { transportUrl: 'https://streams.example/manifest.json', manifest: { types: ['movie'], resources: ['stream'] } },
    ];
    const source = { base: 'https://streams.example/manifest.json', type: 'movie', videoId: 'tt1', stream: STREAM };

    afterEach(() => {
        connectDownloads(null);
        delete global.fetch;
    });

    const askWith = async (answers, film = FILM, { source: from = source, types = ['movie'] } = {}) => {
        let wish = null;
        connectDownloads(BASE);
        global.fetch = async (url, options) => {
            if (url.endsWith('/saved/add')) wish = JSON.parse(options.body);
            const body = answers[url];
            if (body === undefined && !url.startsWith(BASE)) throw new Error('offline');
            return answer(body ?? { films: [], room: 5 });
        };
        const addons = ADDONS.map((addon) => ({ ...addon, manifest: { ...addon.manifest, types } }));
        await askForFilm({ film, source: from, addons, subtitleLanguages: ['ara', null] });
        return wish;
    };

    it('is its words, its pictures and the subtitles that the person reads', async () => {
        const wish = await askWith({
            'https://words.example/meta/movie/tt1.json': { meta: { id: 'tt1', type: 'movie', name: 'The Film', runtime: '90 min' } },
            'https://subs.example/key/subtitles/movie/tt1.json': { subtitles: [{ id: 1, lang: 'ara', url: 'https://subs.example/1.srt' }, { id: 2, lang: 'fre', url: 'https://subs.example/2.srt' }] },
        });
        expect(wish).toMatchObject({
            owner: 'guest', link: LINK, meta: { runtime: '90 min' }, pictures: { poster: 'https://example.org/poster.jpg' },
            subtitles: [{ lang: 'ara', link: 'https://subs.example/1.srt' }], source: { videoId: 'tt1' },
        });
        // This part comes back to the page, so the link is not in it.
        expect(JSON.stringify(wish.about)).not.toContain('secret');
        expect(wish.about.stream.behaviorHints.bingeGroup).toBe('a');
    });

    it('is at least what the page showed of it', async () => {
        const wish = await askWith({ 'https://words.example/meta/movie/tt1.json': { meta: { id: 'tt9', type: 'movie' } } });
        expect(wish).toMatchObject({ meta: { id: 'tt1', type: 'movie', name: 'The Film', videos: [] }, subtitles: [] });
    });

    it('is not an episode without the whole list, which its marks hang on', async () => {
        await expect(askWith({}, EPISODE)).rejects.toThrow('No list of episodes');
    });

    it('has a few subtitles of every language, the best ones', () => {
        const found = [null, {}, { lang: 'ar', url: 'ftp://x' }, ...[1, 2, 3, 4, 5, 6].map((number) => ({ lang: number % 2 ? 'ar' : 'eng', url: `https://x/${number}`, label: 'x' })), { lang: 'ARA', url: 'https://x/7' }].map((entry, place) => toSubtitle(entry, 'https://a', place)).filter(Boolean);
        expect(chooseSubtitles(found, ['ara', 'eng', 'ara']).map(({ lang, link }) => `${lang} ${link.slice(-1)}`)).toEqual(['ara 1', 'ara 3', 'ara 5', 'ara 7', 'eng 2', 'eng 4', 'eng 6']);
        expect(chooseSubtitles(found, [null])).toEqual([]);
        const named = ['The.Film.2020.HDTV', 'The.Film.2020.CD1', 'The.Film.2020.BluRay'].map((title, place) => toSubtitle({ id: String(place), lang: 'ara', url: `https://x/${place}`, title }, 'https://a', place));
        expect(chooseSubtitles(named, ['ara'], { names: ['The.Film.2020.1080p.BluRay.mkv'] })).toEqual([
            { lang: 'ara', label: 'The.Film.2020.BluRay', link: 'https://x/2' }, { lang: 'ara', label: 'The.Film.2020.HDTV', link: 'https://x/0' },
        ]);
    });

    it('has no subtitle of another episode', async () => {
        const subtitles = ['The.Series.S01E03', ...['A', 'B', 'C', 'D'].map((group) => `The.Series.S01E04.${group}`)]
            .map((title, place) => ({ id: String(place), lang: 'ara', url: `https://subs.example/${place}.srt`, title }));
        const wish = await askWith({
            'https://words.example/meta/series/tt2.json': { meta: { id: 'tt2', type: 'series', name: 'The Series', videos: [{ id: 'tt2:1:3' }] } },
            'https://subs.example/key/subtitles/series/tt2%3A1%3A3.json': { subtitles },
        }, EPISODE, { source: { ...source, type: 'series', videoId: 'tt2:1:3' }, types: ['series'] });
        expect(wish.subtitles.map(({ link }) => link)[0]).toBe('https://subs.example/0.srt');
        expect(wish.subtitles.filter(({ link }) => !link.endsWith('/0.srt'))).toEqual([]);
    });

    it('is only brought from a plain link', () => {
        expect(getDownloadLink(STREAM)).toBe(LINK);
        for (const stream of [
            { infoHash: 'a'.repeat(40) }, { url: 'magnet:?xt=1' }, { url: 'https://x/list.m3u8?a=1' }, { url: 'http://127.0.0.1:11470/proxy/x' }, { url: 'nonsense' },
            { url: LINK, behaviorHints: { proxyHeaders: { request: { Referer: 'x' } } } }, { externalUrl: 'https://x' },
        ]) expect(getDownloadLink(stream)).toBe(null);
    });
});

describe('a film that plays from this computer', () => {
    const kept = download({
        state: 'ready', about: { film: EPISODE, stream: { name: 'An add-on', description: '', behaviorHints: { bingeGroup: 'a' } } },
        subtitles: [{ key: 'sub00', lang: 'ara', label: 'Arabic', here: true }, { key: 'sub01', lang: 'eng', label: '', here: false }],
    });

    it('has the subtitles that are here, and the names of its source', () => {
        const stream = toStream(kept, BASE);
        expect(stream).toMatchObject({ url: `${BASE}saved/0123456789abcdef/film`, behaviorHints: { bingeGroup: 'a' }, subtitles: [{ lang: 'ara', url: `${BASE}saved/0123456789abcdef/sub00` }] });
        expect(stream.subtitles).toHaveLength(1);
        expect(getDownloadId(stream)).toBe('0123456789abcdef');
        for (const url of [LINK, 'http://127.0.0.1:11470/saved/0123456789abcdef/filmx', 'https://example.org/saved/0123456789abcdef/film', undefined]) expect(getDownloadId({ url })).toBe(null);
        expect(getDownloadId(null)).toBe(null);
    });

    it('asks the engine itself for its words', async () => {
        const link = await toPlayerLink(async () => 'a/b', kept, BASE);
        const addon = encodeURIComponent(`${BASE}saved/0123456789abcdef/addon/manifest.json`);
        expect(link).toBe(`#/player/a%2Fb/${addon}/${addon}/series/tt2/tt2%3A1%3A3`);
        expect(isKeptLink(link)).toBe(true);
        for (const other of [null, '#/player/a', '#/player/a/https%3A%2F%2Fexample.org%2Fsaved%2Fmanifest.json/x/movie/tt1/tt1']) expect(isKeptLink(other)).toBe(false);
    });
});

describe('the title page', () => {
    it('finds the very episode, when all of it is here', () => {
        const film = download({ state: 'ready' });
        const episode = download({ id: '1', state: 'ready', about: { film: EPISODE } });
        const films = [download({ id: '2', about: { film: EPISODE } }), episode, film];
        expect(findKept(films, 'tt2')).toEqual([episode]);
        expect(findKept(films, 'tt1')).toEqual([film]);
        for (const title of ['tt3', undefined]) expect(findKept(films, title)).toEqual([]);
        expect(findKept([download()], 'tt1')).toEqual([]);
    });
});

describe('what the page says about a download', () => {
    const show = (values) => describeDownload(download(values), BASE, null);

    it('shows a whole percent, and never 100 before the end', () => {
        expect(show()).toMatchObject({ state: 'running', percent: 62, minutesLeft: 3, film: { name: 'The Film' } });
        expect(show({ done: 5.6 * GIGABYTE - 1 }).percent).toBe(99);
        expect(show({ size: 0 }).percent).toBe(0);
        expect(show({ state: 'ready', done: 5.6 * GIGABYTE })).toMatchObject({ percent: 100, minutesLeft: null, speed: null });
    });

    it('has no time without a speed, or without a size', () => {
        expect(show({ speed: 0 })).toMatchObject({ speed: null, minutesLeft: null });
        expect(show({ size: 0 }).minutesLeft).toBe(null);
        expect(show({ state: 'paused' })).toMatchObject({ speed: null, minutesLeft: null });
    });

    it('tells why it stopped, and that it waits only while it runs', () => {
        expect(show({ state: 'failed', reason: 'room', stalled: true })).toMatchObject({ reason: 'room', stalled: false });
        expect(show({ reason: 'room', stalled: true })).toMatchObject({ reason: null, stalled: true });
    });

    it('has the pictures that are here', () => {
        expect(show({ pictures: [{ key: 'poster', here: true }, { key: 'background', here: false }] })).toMatchObject({ poster: `${BASE}saved/0123456789abcdef/poster`, background: null });
    });
});

describe('the download on the tape', () => {
    const shown = (id, state) => ({ id, state });

    it('is the chosen one, else the first that comes down, that waits, or that stopped', () => {
        const all = [shown('a', 'ready'), shown('b', 'failed'), shown('c', 'paused'), shown('w', 'waiting'), shown('d', 'running'), shown('e', 'running')];
        expect(chooseShown(all, 'b').id).toBe('b');
        expect(chooseShown(all, 'a').id).toBe('d');
        expect(chooseShown(all.slice(0, 4), null).id).toBe('w');
        expect(chooseShown(all.slice(0, 3), null).id).toBe('c');
        expect(chooseShown(all.slice(0, 2), null).id).toBe('b');
        expect(chooseShown(all.slice(0, 1), 'a')).toBe(null);
    });

    it('goes from one reel to the other', () => {
        expect(getReels(0)).toEqual([100, 34]);
        expect(getReels(100)).toEqual([34, 100]);
        expect(getReels(50)[0]).toBeCloseTo(getReels(50)[1]);
    });
});

describe('sizes', () => {
    const t = (_key, { done, total }) => `${done} of ${total}`;
    // What keeps a number before its unit in Arabic cannot be seen.
    const seen = (text) => text.replace(/[\u2066\u2069]/g, '');

    it('stay before their unit in a line from right to left', () => {
        expect(formatSize(700 * 1024 ** 2)).toBe('\u2066700 MB\u2069');
    });

    it('say the unit once when it is the same', () => {
        expect(seen(formatSize(700 * 1024 ** 2))).toBe('700 MB');
        expect(seen(formatSizes(3.5 * GIGABYTE, 5.6 * GIGABYTE, t))).toBe('3.5 of 5.6 GB');
        expect(seen(formatSizes(200 * 1024 ** 2, 5.6 * GIGABYTE, t))).toBe('200 MB of 5.6 GB');
        expect(seen(formatSizes(0, 5.6 * GIGABYTE, t))).toBe('0 of 5.6 GB');
    });

    it('of a slow start are not nothing', () => {
        expect(seen(formatSize(400 * 1024))).toBe('400 KB');
        expect(seen(formatSize(1024 ** 2))).toBe('1 MB');
    });
});
