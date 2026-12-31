// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const loadSource = require('./loadSource');

const t = (key, values) => values ? `${key} ${Object.values(values).join(' ')}` : key;
const { findDownload } = loadSource('src/common/Downloads/links.ts', { 'stremio/common/savedStreamLink': { getStreamAddon: () => null } });

const film = { id: 'tt1', type: 'movie', name: 'Film', videoId: null, season: null, episode: null };
const direct = { url: 'https://a.test/film.mkv' };
const torrent = { infoHash: 'abc' };
const kept = (state, done, more = {}) => ({ id: '1', about: { film, stream: {} }, added: 1, state, size: 1000, done, speed: 0, stalled: false, pictures: [], subtitles: [], ...more });

const render = ({ films = [], isEngineHere = true, streams = [direct], loadingCount = 0, isAsked = false, ...props } = {}) => {
    const asked = [];
    const shown = { press: undefined };
    const { default: DownloadCard } = loadSource('src/routes/Details/Deck/DownloadCard.tsx', {
        'react-i18next': { useTranslation: () => ({ t }) },
        'react-router': { useNavigate: () => (path) => asked.push(path) },
        '@stremio/stremio-icons/react': { __esModule: true, default: ({ name }) => React.createElement('i', null, name) },
        'stremio/components/Button': { __esModule: true, default: ({ children, onClick, 'aria-disabled': off }) => {
            shown.press = onClick;
            return React.createElement('div', { 'data-off': String(off) }, children);
        } },
        'stremio/common/Downloads': {
            canDownload: ({ url }) => url !== undefined,
            findDownload,
            useIsAsked: () => isAsked,
            useDownloads: () => isEngineHere ? { base: 'http://127.0.0.1:1/', films, room: 1 } : null,
            useDownloadFilm: ({ stream, addon }) => {
                asked.push([stream, addon]);
                return stream?.url && addon ? () => asked.push('download') : null;
            },
        },
        'stremio/common/format': { formatSizes: (done, total) => `${done}/${total}`, inOnePiece: (text) => text, formatTimeLeft: (minutes) => `${minutes} left` },
        '../Streams/pickBest': { __esModule: true, default: (found, wish) => wish === null ? found : found.slice().reverse() },
        '../Streams/useStreamsByAddon': { __esModule: true, default: () => ({ groups: [{ addon: { transportUrl: 'https://a.test/manifest.json' }, streams }], loadingCount }) },
        'stremio/routes/Downloads/describe': loadSource('src/routes/Downloads/describe.ts'),
        'stremio/routes/Downloads/useWords': {
            getProgressWords: ({ state, minutesLeft }) => state === 'running' ? minutesLeft !== null ? `${minutesLeft} left` : null : state,
        },
    });
    const html = renderToStaticMarkup(React.createElement(DownloadCard, { streams: [], playing: direct, ranking: null, film, waiting: false, ...props }));
    return { html, text: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), asked, press: shown.press };
};

describe('the card that keeps a film', () => {
    it('offers the source behind the play key', () => {
        const { html, text, asked, press } = render();
        expect(text).toBe('download DETAILS_DOWNLOAD DETAILS_WATCH_OFFLINE');
        expect(html).toContain('data-off="false"');
        expect(asked).toEqual([[direct, 'https://a.test/manifest.json']]);
        press();
        expect(asked[1]).toBe('download');
    });

    it('waits for the play key, although a source is here already', () => {
        const early = render({ playing: null, loadingCount: 1, waiting: true });
        expect(early.text).toBe('download DETAILS_DOWNLOAD DETAILS_WATCH_OFFLINE');
        expect(early.html).toContain('data-off="true"');
        expect(early.press).toBe(undefined);
        // The key goes on with its saved link, and the add-ons had their time.
        expect(render({ playing: null, loadingCount: 1 }).press).toBeDefined();
    });

    it('says that it was pressed, and takes no second press', () => {
        const pressed = render({ isAsked: true });
        expect(pressed.text).toBe('download DETAILS_DOWNLOAD_STARTS DETAILS_WATCH_OFFLINE');
        expect(pressed.press).toBe(undefined);
    });

    it('is not there without an engine that keeps films, and for a source that cannot be kept', () => {
        expect(render({ isEngineHere: false }).html).toBe('');
        expect(render({ playing: torrent, streams: [torrent, direct] }).html).toBe('');
        expect(render({ playing: null, streams: [torrent] }).html).toBe('');
    });

    it('keeps its place while the sources come', () => {
        expect(render({ playing: null, streams: [], loadingCount: 1 }).html).toContain('data-off="true"');
        expect(render({ playing: null, streams: [], waiting: true }).html).toContain('data-off="true"');
    });

    it('takes the best source that can be kept when a saved link plays', () => {
        const better = { url: 'https://a.test/better.mkv' };
        expect(render({ playing: null, streams: [torrent, direct, better] }).asked[0][0]).toBe(direct);
        expect(render({ playing: null, streams: [torrent, direct, better], ranking: {} }).asked[0][0]).toBe(better);
    });

    it('says how far a download is, and leads to all of them', () => {
        const running = render({ films: [kept('running', 420, { speed: 1 })] });
        expect(running.text).toBe('download 42% 10 left');
        running.press();
        expect(running.asked).toContain('/downloads');
        expect(running.html).toContain('--done:0.42');
        expect(render({ films: [kept('running', 420)] }).text).toBe('download 42% 420/1000');
        expect(render({ films: [kept('paused', 420)] }).text).toBe('download 42% paused');
        expect(render({ films: [kept('waiting', 0)] }).text).toBe('download waiting');
        expect(render({ films: [kept('failed', 420)] }).text).toBe('download failed 42%');
    });

    it('says that the film is here, whatever plays', () => {
        const ready = render({ films: [kept('ready', 1000)], playing: null, streams: [] });
        expect(ready.text).toBe('checkmark DETAILS_ON_DEVICE DETAILS_PLAYS_OFFLINE');
        expect(ready.html).not.toContain('--done');
    });

    it('knows an episode from the others of its series', () => {
        const other = kept('ready', 1000, { about: { film: { ...film, videoId: 'tt1:1:2' }, stream: {} } });
        expect(render({ films: [other], film: { ...film, videoId: 'tt1:1:1' } }).text).toContain('DETAILS_DOWNLOAD');
        expect(render({ films: [other], film: { ...film, videoId: 'tt1:1:2' } }).text).toContain('DETAILS_ON_DEVICE');
    });

    it('prefers the download that works to one that stopped', () => {
        expect(findDownload([kept('failed', 1), kept('running', 2), kept('ready', 3)], film).state).toBe('ready');
        expect(findDownload([kept('failed', 1), kept('running', 2)], film).state).toBe('running');
        expect(findDownload([kept('failed', 1)], film).state).toBe('failed');
        expect(findDownload([], film)).toBe(null);
    });
});
