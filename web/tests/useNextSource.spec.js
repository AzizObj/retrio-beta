// Copyright (C) 2026 The Noir Authors

const renderHooks = require('./renderPlayerHooks');

const TITLES = ['The First Day', 'Rain in May', 'A Quiet House', 'The Long Night', 'Coffee & Bread', 'Old Friends'];
const VIDEOS = TITLES.map((title, index) => ({ id: `tt1:1:${index + 1}`, title, season: 1, episode: index + 1, deepLinks: { player: null } }));
const ADDON = { transportUrl: 'https://a.example/manifest.json', manifest: { id: 'a', types: ['series'], resources: ['stream'] } };
const file = (filename, more) => ({ name: '1080p', url: `https://film/${filename}`, behaviorHints: { filename, ...more } });
const right = file('Show.S01E05.Coffee.and.Bread.1080p.WEB-DL.x264-GRP.mkv');
const four = file('Show.S01E04.The.Long.Night.1080p.WEB-DL.x264-GRP.mkv');

describe('the link that the next episode opens with', () => {
    let asked;
    let answer;
    let location;
    let hooks;
    let found;
    const listeners = {};
    beforeEach(() => {
        asked = 0;
        answer = [right];
        location = { state: null };
        global.window = { addEventListener: (name, listener) => { listeners[name] = listener; }, removeEventListener: () => {} };
        Object.defineProperty(global, 'navigator', { value: { onLine: true }, configurable: true });
        global.fetch = async () => {
            asked++;
            return { ok: true, json: async () => ({ streams: answer }) };
        };
        // The core reads a size only when it is a whole number.
        const encodeStream = async ({ url, behaviorHints }) => typeof url === 'string' && Number.isInteger(behaviorHints?.videoSize ?? 0) ? `core-${url}` : null;
        const core = { transport: { encodeStream, decodeStream: async () => null } };
        const profile = { addons: [ADDON] };
        const live = { current: null };
        const ranking = { quality: null, size: null, readyFirst: false };
        hooks = renderHooks((load) => load('useNextSource'), {
            'react-router': { useLocation: () => location },
            'stremio/common': { useLiveRef: (current) => Object.assign(live, { current }), useProfile: () => profile },
            'stremio/core': { useCore: () => core },
            'stremio/common/SourceChoice/useSeriesSource': { __esModule: true, default: () => null },
            '../Details/Streams/useRanking': { __esModule: true, default: () => ranking },
        });
    });
    afterEach(() => hooks.close());

    const address = { metaTransportUrl: 'https://films.example/manifest.json', type: 'series', id: 'tt1' };
    const selected = (episode, stream = four) => ({ stream, streamRequest: { base: ADDON.transportUrl, path: { id: `tt1:1:${episode}` } } });
    // The hooks get a new render for what they have put into their state.
    const play = async (episode, isTime, stream) => {
        const props = { nextVideo: VIDEOS[episode], episodes: VIDEOS, isWaiting: false, selected: selected(episode, stream), address, isTime };
        for (let times = 0; times < 3; times++) {
            hooks.render(props);
            await new Promise((resolve) => setImmediate(resolve));
        }
        found = hooks.render(props);
        return found?.link ?? null;
    };
    const link = (stream) => expect.stringContaining(encodeURIComponent(`core-${stream.url}`));

    test('is there before the end, and nobody asks earlier', async () => {
        expect(await play(4, false)).toBe(null);
        expect(asked).toBe(0);
        expect(await play(4, true)).toEqual(link(right));
        expect(await play(4, false)).toEqual(link(right));
        expect(asked).toBe(1);
    });

    test('is checked only when some file says which episode it is', async () => {
        await play(4, true);
        expect(found.isChecked).toBe(true);
        answer = [file('Show S01E06.mkv'), file('Show S01E06 1080p.mkv')];
        expect(await play(5, true)).not.toBe(null);
        expect(found.isChecked).toBe(false);
    });

    test('is never one that the core cannot read', async () => {
        const sharp = { ...file('Show.S01E05.Coffee.and.Bread.2160p.WEB-DL.x265-GRP.mkv', { videoSize: 123.5 }), name: '4K' };
        answer = [{ name: 'Notice', title: 'Renew your subscription' }, sharp, right];
        expect(await play(4, true)).toEqual(link(right));
    });

    test('is there when an add-on answers with something else than words', async () => {
        const odd = [1080, { a: 1 }, ['x']];
        answer = [null, 7, 'text', [], { behaviorHints: 5 }, ...odd.flatMap((value) => [{ ...right, name: value }, { ...right, description: value }, { ...right, url: value }, { ...right, behaviorHints: { filename: value } }]), right];
        expect(await play(4, true)).toEqual(link(right));
    });

    test('is none when nothing can be read, and the page of the episode chooses', async () => {
        answer = [{ name: 'Notice', title: 'Renew your subscription' }];
        expect(await play(4, true)).toBe(null);
    });

    test('is looked for again when the app goes on with another source in the last minutes', async () => {
        await play(4, true);
        location = { state: { isOtherSource: true } };
        expect(await play(4, true, file('Show.S01E04.The.Long.Night.1080p.BluRay.x265-B.mkv'))).toEqual(link(right));
        expect(asked).toBe(2);
    });

    test('is a new one for whoever comes back to the episode', async () => {
        await play(4, true);
        expect(await play(5, false)).toBe(null);
        expect(await play(4, false)).toBe(null);
    });
});
