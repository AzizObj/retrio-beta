// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, it, jest */

global.window = { addEventListener: () => undefined };
global.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
const loadSource = require('./loadSource');
const renderHooks = require('./renderPlayerHooks');
const weigh = loadSource('src/routes/Details/Streams/weigh.ts').default;
const { NO_PLACE } = loadSource('src/common/WatchProgress/places.ts');

const TITLES = ['The First Day', 'Rain in May', 'A Quiet House', 'The Long Night', 'Coffee & Bread', 'Old Friends'];
const VIDEOS = TITLES.map((title, index) => ({ id: `tt1:1:${index + 1}`, title, season: 1, episode: index + 1, released: null, deepLinks: {} }));
const ID = 'tt1:1:5';
const LINK = '#/player/old/a/b/series/tt1/tt1%3A1%3A5';
const KEPT = '#/player/kept';
const file = (filename, name = '1080p') => ({ name, description: name, url: `https://film/${filename}`, behaviorHints: { filename } });
const addon = (id, ...streams) => ({ addon: { transportUrl: `https://${id}/manifest.json`, manifest: { id } }, content: { type: 'Ready', content: streams } });
const loading = (id) => ({ ...addon(id), content: { type: 'Loading' } });
const other = file('Show.S01E05.The.Long.Night.Part.2.2160p.WEB-X.mkv', '4K');
const right = file('Show.S01E05.Coffee.and.Bread.1080p.WEB-DL.H264-WEB.mkv');

describe('the button that plays an episode', () => {
    let hooks;
    let saved;
    let isPending;
    let isLate;
    let items;
    const rememberStart = jest.fn();
    beforeEach(() => {
        saved = other;
        isPending = false;
        isLate = false;
        items = [];
        rememberStart.mockClear();
        hooks = renderHooks((load) => load('../Details/usePrimaryAction'), {
            'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
            'stremio/common': { useModelState: () => ({ items }), useProfile: () => ({ settings: { playerType: null } }) },
            'stremio/common/Downloads': { isKeptLink: (link) => link === KEPT },
            './useSavedStream': { __esModule: true, default: (link) => ({ stream: link !== null && !isPending ? link === LINK ? saved : right : null, pending: link !== null && isPending }) },
            './useEpisodeNavigation': { __esModule: true, default: () => ({ openEpisode: () => undefined }) },
            './usePatience': { __esModule: true, default: (isWaiting) => isWaiting && isLate },
            './Streams/useRanking': { __esModule: true, default: () => ({ quality: null, size: null, readyFirst: false }) },
            './Streams/useStreamPlay': { __esModule: true, default: (stream) => ({ href: stream !== null ? `#/player/${stream.behaviorHints.filename}` : null, play: () => undefined }) },
            './Streams/openedSource': { rememberStart },
        });
    });
    afterEach(() => hooks.close());

    const render = ({ streams = [addon('a', other, right)], place = {}, type = 'series', ...more } = {}) => {
        const metaItem = { id: 'tt1', type, videos: VIDEOS };
        const props = {
            metaItem, isUnknown: false, type, videoId: ID, libraryItem: null, streams, canMarkWatched: true, selectedSeason: null, readyLink: null, readyId: ID, isWeighing: false,
            places: { [ID]: { ...NO_PLACE, time: 1100000, duration: 2500000, link: LINK, updated: 1, ...place } },
            scales: weigh(streams, { video: type === 'movie' ? null : VIDEOS[4], videos: VIDEOS, chosen: null }),
            ...more,
        };
        const result = hooks.render(props);
        return { ...result, press: () => {
            result.action.onClick();
            return rememberStart.mock.calls.at(-1);
        } };
    };

    it('takes the right one from its beginning, and says nothing of the old place', () => {
        const { action, place, press } = render();
        expect(action).toMatchObject({ label: 'CTX_PLAY', sublabel: null, href: `#/player/${right.behaviorHints.filename}` });
        expect(place).toEqual(NO_PLACE);
        expect(press()).toEqual([ID, { isChecked: true, leaves: { link: LINK }, offersPlace: false, note: null }]);
    });

    it('does not play the link that is ready before somebody knows that it is this episode', () => {
        const readyLink = LINK;
        // The title, the names of its episodes, and the saved source itself are still on their way.
        expect(render({ readyLink, metaItem: null }).usesReadyLink).toBe(false);
        expect(render({ readyLink, metaItem: null }).action).toMatchObject({ disabled: true });
        expect(render({ readyLink, isWeighing: true }).action).toMatchObject({ disabled: true });
        isPending = true;
        expect(render({ readyLink }).usesReadyLink).toBe(false);
        isPending = false;
        expect(render({ readyLink })).toMatchObject({ usesReadyLink: false, action: { href: `#/player/${right.behaviorHints.filename}` } });
        saved = right;
        expect(render({ readyLink })).toMatchObject({ usesReadyLink: true, action: { label: 'LIBRARY_RESUME', href: LINK } });
    });

    it('plays the ready link at once when somebody has looked at it', () => {
        const checked = { readyLink: LINK, place: { checked: true } };
        for (const more of [{ metaItem: null }, { isWeighing: true }, { streams: [loading('a')] }, {}]) {
            const { action, usesReadyLink, press } = render({ ...checked, ...more });
            expect(usesReadyLink).toBe(true);
            expect(action).toMatchObject({ label: 'LIBRARY_RESUME', href: LINK });
            expect(press()).toEqual([ID, { isChecked: true, leaves: null, offersPlace: expect.any(Boolean), note: null }]);
        }
    });

    it('looks once at the film of a ready link, and never again', () => {
        const film = { name: 'Harbour Lights: Part 2', year: 2011, length: null };
        const [first, second] = [file('Harbour.Lights.Part.1.2010.2160p.mkv', '4K'), file('Harbour.Lights.Part.2.2011.1080p.mkv')];
        const streams = [addon('a', first, second)];
        const scales = weigh(streams, { video: null, videos: [], film, chosen: null });
        const page = { type: 'movie', readyLink: LINK, streams, scales };
        expect(render({ ...page, metaItem: null }).usesReadyLink).toBe(false);
        expect(render({ ...page, metaItem: null, place: { checked: true, judged: true } }).action).toMatchObject({ href: LINK });
        // Films were called checked before anybody looked at their names.
        expect(render({ ...page, metaItem: null, place: { checked: true } }).usesReadyLink).toBe(false);
        saved = first;
        expect(render(page).action).toMatchObject({ label: 'CTX_PLAY', href: `#/player/${second.behaviorHints.filename}` });
        saved = second;
        const { action, press } = render(page);
        expect(action).toMatchObject({ label: 'LIBRARY_RESUME', href: LINK });
        expect(press()).toEqual([ID, { isChecked: true, leaves: null, offersPlace: true, note: null }]);
    });

    it('asks nothing about one from this computer', () => {
        expect(render({ type: 'movie', readyLink: KEPT }).usesReadyLink).toBe(true);
    });

    it('goes on with the doubtful one when nobody has better, and says so', () => {
        const { action, press } = render({ streams: [addon('a', other)] });
        expect(action).toMatchObject({ label: 'LIBRARY_RESUME', href: `#/player/${other.behaviorHints.filename}` });
        expect(press()).toEqual([ID, { isChecked: false, leaves: null, offersPlace: expect.any(Boolean), note: 'other' }]);
    });

    it('looks at the episode of the address when the page still has the one before', () => {
        const next = 'tt1:1:6';
        const places = (checked) => ({ [ID]: { ...NO_PLACE, time: 1100000, link: 'old', checked: true }, [next]: { ...NO_PLACE, time: 1100000, duration: 2500000, link: LINK, checked } });
        expect(render({ readyLink: LINK, readyId: next, places: places(false) }).usesReadyLink).toBe(false);
        expect(render({ readyLink: LINK, readyId: next, places: places(true) })).toMatchObject({ usesReadyLink: true, action: { href: LINK } });
        // The page of the whole series would go on with another episode.
        const { action, press } = render({ videoId: null, readyLink: KEPT, readyId: next, places: {}, streams: [] });
        expect(action).toMatchObject({ href: KEPT });
        expect(press()).toEqual([next, null]);
    });

    it('waits for the title only for a while, and then says of nothing that it was checked', () => {
        saved = right;
        isLate = true;
        const { usesReadyLink, press } = render({ readyLink: LINK, metaItem: null, streams: [loading('a')] });
        expect(usesReadyLink).toBe(true);
        expect(press()[1].isChecked).toBe(false);
        const unknown = render({ readyLink: LINK, metaItem: null, isUnknown: true });
        expect(unknown.usesReadyLink).toBe(true);
        expect(unknown.press()[1].isChecked).toBe(false);
    });

    it('says of nothing that it was checked when the series has no titles to hold it against', () => {
        saved = null;
        const scales = weigh([], { video: null, videos: VIDEOS, chosen: null });
        expect(render({ scales, place: { time: 0, link: null } }).press()[1].isChecked).toBe(false);
    });

    it('says of nothing that it was checked when no file says which episode it is', () => {
        const [silent, next] = [file('Show S01E05.mkv'), file('Show.S01E05.1080p.WEB-X.mkv')];
        saved = silent;
        expect(render({ streams: [addon('a', silent, next)] }).press()[1]).toMatchObject({ isChecked: false, note: null, leaves: null });
        // One that says it is enough to hold the others against.
        expect(render({ streams: [addon('a', silent, next, right)] }).press()[1].isChecked).toBe(true);
    });

    it('asks the source of the place, and not the one that somebody only had a look at', () => {
        items = [{ _id: 'tt1', state: { videoId: ID }, deepLinks: { player: '#/player/looked-at/a/b/series/tt1/tt1%3A1%3A5' } }];
        expect(render().press()[1].leaves).toEqual({ link: LINK });
        // A place from another device has no source of its own.
        expect(render({ place: { link: null } }).press()[1]).toMatchObject({ isChecked: true, leaves: null });
        // What this one opened last is another episode, so the minute is offered and not taken for right.
        items = [{ ...items[0], deepLinks: { player: LINK } }];
        expect(render({ place: { link: null } }).press()[1]).toMatchObject({ isChecked: true, leaves: { link: null }, offersPlace: true });
    });

    it('is as always for an episode that nobody has started', () => {
        saved = null;
        const { action, press } = render({ place: { time: 0, link: null } });
        expect(action).toMatchObject({ label: 'CTX_PLAY', href: `#/player/${right.behaviorHints.filename}` });
        expect(press()).toEqual([ID, { isChecked: true, leaves: null, offersPlace: expect.any(Boolean), note: null }]);
    });
});
