// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, jest, test */

const renderHooks = require('./renderPlayerHooks');

const TITLES = ['The First Day', 'Rain in May', 'A Quiet House', 'The Long Night', 'Coffee & Bread', 'Old Friends'];
const VIDEOS = TITLES.map((title, index) => ({ id: `tt1:1:${index + 1}`, title, season: 1, episode: index + 1, deepLinks: { player: null } }));
const ID = 'tt1:1:6';
const ADDON = 'https://a.example/manifest.json';
const file = (filename, more) => ({ name: '1080p', url: `https://film/${filename}`, behaviorHints: { filename, bingeGroup: 'one' }, ...more });
const wrong = file('Show.S01E06.Coffee.and.Bread.1080p.mkv');
const alsoWrong = file('Show.S01E06.Coffee.and.Bread.1080p.WEB-X.mkv');
const right = file('Show.S01E06.Old.Friends.1080p.mkv');

describe('what goes on after a source that can be another episode', () => {
    let hooks;
    let start;
    let place;
    let hasPlayed;
    let tried;
    let location;
    const navigate = jest.fn();
    const rememberStart = jest.fn();
    const markBroken = jest.fn();
    beforeEach(() => {
        start = { isChecked: false, leaves: null, offersPlace: false, note: 'other' };
        place = { time: 600000, link: '#/player/old/rest' };
        hasPlayed = false;
        tried = [];
        [navigate, rememberStart, markBroken].forEach((mock) => mock.mockClear());
        const core = { transport: { encodeStream: async ({ url }) => `core-${url}` } };
        location = { pathname: '/player/old/rest', search: '', state: null };
        const profile = { addons: [{ transportUrl: ADDON }] };
        hooks = renderHooks((load) => load('useNewLink'), {
            'react-router': { useLocation: () => location, useNavigate: () => navigate },
            'stremio/common': { useProfile: () => profile },
            'stremio/common/WatchProgress': { getPlaces: () => ({ [ID]: place }), isTrusted: (one, isFilm) => one?.checked === true && (one.judged || !isFilm) },
            'stremio/core': { useCore: () => core },
            '../Details/Streams/brokenSources': { markBroken },
            '../Details/Streams/openedSource': { getStart: () => start, rememberStart, getTried: () => tried, rememberTried: (_id, keys) => { tried = keys; } },
        });
    });
    afterEach(() => hooks.close());

    const goOn = async (sources, { stopped = wrong, episodes = VIDEOS, film = null } = {}) => {
        const { choose, goOn } = hooks.render({
            session: { hasPlayed: () => hasPlayed, getTime: () => 700000 },
            selected: { stream: stopped, streamRequest: { base: ADDON, path: {} } },
            titleId: 'tt1', videoId: ID, episodes, film, isTorrent: false, isLive: false,
        });
        const next = choose(sources, []);
        if (next !== null) await goOn(next, new AbortController().signal);
        return next;
    };

    test('is the right episode from its start, and the app says so also when the link was old', async () => {
        const next = await goOn([alsoWrong, right]);
        expect(next).toMatchObject({ stream: right, isOtherSource: true, beginsAgain: true });
        expect(markBroken).toHaveBeenCalledWith(wrong);
        expect(rememberStart.mock.calls[0][1]).toEqual({ isChecked: true, leaves: { link: place.link }, offersPlace: false, note: null });
        expect(navigate.mock.calls[0][1].state).toMatchObject({ isOtherSource: true, beginsAgain: true, time: 0 });
    });

    test('is judged as the film that the page knows by now, and no link goes into the history', async () => {
        const [stopped, old, good] = [file('Harbour.2021.1080p.mkv'), file('Harbour.1984.1080p.mkv'), file('Harbour.2021.1080p.WEB.mkv')];
        const none = [];
        start = null;
        expect(await goOn([old], { stopped, episodes: none })).not.toBe(null);
        location = { ...location, state: { isNewLink: true } };
        tried = [];
        expect(await goOn([old, good], { stopped, episodes: none, film: { name: 'Harbour', year: 2021, length: null } })).toMatchObject({ stream: good });
        expect(tried).toEqual([stopped.url]);
        expect(JSON.stringify(navigate.mock.calls)).not.toContain('"tried"');
    });

    test('says what is wrong with the next one, when nobody has seen the first', async () => {
        await goOn([alsoWrong]);
        expect(rememberStart.mock.calls[0][1]).toMatchObject({ isChecked: false, note: 'other' });
        expect(navigate.mock.calls[0][1].state).toMatchObject({ beginsAgain: false, time: 700000 });
        hasPlayed = true;
        await goOn([alsoWrong]);
        expect(rememberStart.mock.calls[1][1].note).toBe(null);
    });

    test('keeps what was said before the titles are there', async () => {
        expect(await goOn([alsoWrong], { episodes: [] })).toMatchObject({ stream: alsoWrong, note: 'other' });
    });

    test('is one like it when the person took it by hand', async () => {
        start = { ...start, isChecked: true, note: null };
        expect(await goOn([right, alsoWrong])).toMatchObject({ stream: alsoWrong, note: null });
    });

    test('is nothing when only another episode is left for a right one', async () => {
        expect(await goOn([wrong], { stopped: right })).toBe(null);
    });
});
