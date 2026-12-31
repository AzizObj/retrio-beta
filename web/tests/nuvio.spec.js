// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, it, jest */

const loadSource = require('./loadSource');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 31, 9);
const ago = (days) => NOW - days * DAY;
const HOUR = 60 * 60 * 1000;

const { toTitles } = loadSource('src/common/Moving/nuvioTitles.ts');
const { choose } = loadSource('src/common/Moving/choose.ts');
const { listEpisodes } = loadSource('src/common/Moving/episodes.ts');

// Two seasons of three. The last one is not out yet.
const EPISODES = [[0, 1], [1, 1], [1, 2], [1, 3], [2, 1], [2, 2], [2, 3]].map(([season, episode], index) => ({ id: `tt0000002:${season}:${episode}`, season, episode, released: index === 6 ? ago(-7) : ago(400) }));
const createFilms = (change) => ({
    toImdb: jest.fn(async () => null),
    getNames: jest.fn(async () => new Map()),
    getEpisodes: jest.fn(async () => EPISODES),
    ...change,
});
const saved = (id, change) => ({ content_id: id, content_type: 'movie', name: id, poster: 'https://a.example/p.jpg', poster_shape: 'POSTER', added_at: ago(30), ...change });
const played = (id, position, change) => ({ content_id: id, content_type: 'movie', video_id: id, season: null, episode: null, position: position * HOUR, duration: 2 * HOUR, last_watched: ago(1), ...change });
const seen = (id, change) => ({ content_id: id, content_type: 'movie', title: id, season: null, episode: null, watched_at: ago(2), ...change });
const show = (season, episode, change) => ({ content_type: 'series', season, episode, ...change });
const bring = async (lists, films = createFilms()) => (await choose({ titles: await toTitles({ library: [], progress: [], watched: [], ...lists }, films, NOW), addons: [], profiles: 1 })).titles;

describe('a series of Nuvio that somebody is inside of', () => {
    const at = (season, episode, position, day) => played('tt0000002', position, show(season, episode, { video_id: `tt0000002:${season}:${episode}`, last_watched: ago(day) }));
    const mark = (season, episode, day) => seen('tt0000002', show(season, episode, { watched_at: ago(day) }));
    const place = async (lists, films) => (await bring({ library: [saved('tt0000002', { content_type: 'series' })], ...lists }, films)).tt0000002.state;

    it('goes on inside an episode that is seen once more', async () => {
        expect(await place({ progress: [at(1, 1, 1, 1)], watched: [mark(1, 1, 30)] })).toMatchObject({ video_id: 'tt0000002:1:1', timeOffset: HOUR });
        expect(await place({ progress: [at(1, 1, 1, 30)], watched: [mark(1, 1, 1)] })).toMatchObject({ video_id: 'tt0000002:1:2', timeOffset: 1 });
    });

    it('stays inside an episode when an earlier one is marked, also with others between them that nobody saw', async () => {
        expect(await place({ progress: [at(1, 3, 1, 10)], watched: [mark(1, 1, 1)] })).toMatchObject({ video_id: 'tt0000002:1:3', timeOffset: HOUR });
        expect(await place({ progress: [at(2, 1, 1, 10)], watched: [mark(1, 2, 1)] })).toMatchObject({ video_id: 'tt0000002:2:1', timeOffset: HOUR });
        expect(await place({ progress: [at(1, 1, 1, 10)], watched: [mark(1, 3, 1)] })).toMatchObject({ video_id: 'tt0000002:2:1', timeOffset: 1 });
    });

    it('goes on after a later episode that was finished since', async () => {
        expect(await place({ progress: [at(1, 1, 1, 10)], watched: [mark(1, 2, 1)] })).toMatchObject({ video_id: 'tt0000002:1:3', timeOffset: 1 });
    });

    it('stays where it was when only the episodes before it are marked since, or nobody knows the list', async () => {
        expect(await place({ progress: [at(1, 3, 1, 10)], watched: [mark(1, 1, 1), mark(1, 2, 1)] })).toMatchObject({ video_id: 'tt0000002:1:3', timeOffset: HOUR });
        expect(await place({ progress: [at(1, 1, 1, 10)], watched: [mark(1, 2, 1)] }, createFilms({ getEpisodes: async () => null }))).toMatchObject({ video_id: 'tt0000002:1:1', timeOffset: HOUR });
    });

    it('is over once all of it was marked, also when nobody knows the list', async () => {
        const all = seen('tt0000002', { content_type: 'series', watched_at: ago(1) });
        expect(await place({ progress: [at(1, 1, 1, 10)], watched: [all] }, createFilms({ getEpisodes: async () => null }))).toMatchObject({ timeOffset: 0, timesWatched: 1 });
    });

    it('asks for the list only where it changes something', async () => {
        const films = createFilms();
        await place({ progress: [at(1, 1, 1, 1)] }, films);
        expect(films.getEpisodes).not.toHaveBeenCalled();
    });

    it('marks nothing that came out after all of it was marked', async () => {
        const { tt0000002 } = await bring({ library: [saved('tt0000002', { content_type: 'series' })], watched: [seen('tt0000002', { content_type: 'series', watched_at: ago(500) })] });
        expect(tt0000002.state.watchedVideos).toBeUndefined();
        expect(tt0000002.state.timesWatched).toBe(1);
    });

    it('reads the numbers of an episode from its id', async () => {
        const row = played('tt0000002', 1, { content_type: 'series', video_id: 'tt0000002:1:3' });
        expect(await place({ progress: [row] })).toMatchObject({ video_id: 'tt0000002:1:3', timeOffset: HOUR });
    });
});

describe('a library of Nuvio', () => {
    it('knows a show at TMDB by its id, and a title that is there twice by both of them', async () => {
        const films = createFilms({ toImdb: jest.fn(async (kind) => kind === 'series' ? 'tt0000002' : 'tt0000001') });
        const { tt0000002 } = await bring({ library: [saved('tmdb:tv:42', { content_type: '', name: '', poster: null }), saved('tt0000002', { content_type: 'series', name: 'The Show' })] }, films);
        expect(films.toImdb).toHaveBeenCalledWith('series', '42');
        expect(tt0000002).toMatchObject({ type: 'series', name: 'The Show', poster: 'https://a.example/p.jpg' });
    });

    it('keeps a title whose day no calendar has', async () => {
        const { tt0000001 } = await bring({ library: [saved('tt0000001', { added_at: 17e17 })] });
        expect(tt0000001._ctime).toBeNull();
    });

    it('comes with the day that a title was put into it', async () => {
        const { tt0000001 } = await bring({ library: [saved('tt0000001', { poster_shape: 'LANDSCAPE' })] });
        expect(tt0000001).toMatchObject({ name: 'tt0000001', type: 'movie', poster: 'https://a.example/p.jpg', posterShape: 'landscape', removed: false, temp: false, _ctime: new Date(ago(30)).toISOString() });
        expect(tt0000001.state).toMatchObject({ timeOffset: 0, flaggedWatched: 0, timesWatched: 0, lastWatched: null });
    });

    it('goes on with a film where somebody stopped', async () => {
        const { tt0000001 } = await bring({ library: [saved('tt0000001')], progress: [played('tt0000001', 1)] });
        expect(tt0000001.state).toMatchObject({ video_id: 'tt0000001', timeOffset: HOUR, duration: 2 * HOUR, flaggedWatched: 0, lastWatched: new Date(ago(1)).toISOString() });
    });

    it('takes a film for watched when it was seen to its end or marked', async () => {
        const { tt0000001, tt0000003 } = await bring({ library: [saved('tt0000001'), saved('tt0000003')], progress: [played('tt0000001', 1.9)], watched: [seen('tt0000003')] });
        [tt0000001, tt0000003].forEach(({ state }) => expect(state).toMatchObject({ timeOffset: 0, flaggedWatched: 1, timesWatched: 1 }));
    });

    it('goes on with a film that is watched a second time, and not with one that was marked later', async () => {
        const again = await bring({ library: [saved('tt0000001')], progress: [played('tt0000001', 1)], watched: [seen('tt0000001')] });
        expect(again.tt0000001.state).toMatchObject({ timeOffset: HOUR, flaggedWatched: 1 });
        const after = await bring({ library: [saved('tt0000001')], progress: [played('tt0000001', 1, { last_watched: ago(3) })], watched: [seen('tt0000001')] });
        expect(after.tt0000001.state).toMatchObject({ timeOffset: 0, flaggedWatched: 1 });
    });

    it('shows what was only played among what somebody goes on with, and not in the library', async () => {
        const films = createFilms({ getNames: jest.fn(async () => new Map([['tt0000001', { name: 'The Film', poster: 'https://b.example/p.jpg' }]])) });
        const { tt0000001 } = await bring({ progress: [played('tt0000001', 1)] }, films);
        expect(tt0000001).toMatchObject({ name: 'The Film', poster: 'https://b.example/p.jpg', removed: true, temp: true });
        expect(films.getNames).toHaveBeenCalledWith('movie', ['tt0000001']);
    });

    it('keeps the place of a title that nobody can name, without an empty card', async () => {
        const { tt0000001 } = await bring({ progress: [played('tt0000001', 1)] });
        expect(tt0000001).toMatchObject({ removed: true, temp: false });
        expect(tt0000001.state.timeOffset).toBe(HOUR);
    });

    it('reads the seconds of old rows', async () => {
        const { tt0000001 } = await bring({ library: [saved('tt0000001')], progress: [played('tt0000001', 0, { position: 3600, duration: 7200, last_watched: Math.floor(ago(1) / 1000) })] });
        expect(tt0000001.state).toMatchObject({ timeOffset: HOUR, duration: 2 * HOUR, lastWatched: new Date(ago(1)).toISOString() });
    });

    it('reads numbers that come as text', async () => {
        const { tt0000001 } = await bring({ library: [saved('tt0000001', { added_at: String(ago(30)) })], progress: [played('tt0000001', 0, { position: String(HOUR), duration: String(2 * HOUR), last_watched: String(ago(1)) })] });
        expect(tt0000001.state).toMatchObject({ timeOffset: HOUR, duration: 2 * HOUR });
    });

    it('does not fall over rows that are damaged', async () => {
        const titles = await bring({ library: [{}, { content_id: null }, { content_id: 7 }, saved('tt0000001', { name: null, poster: 'javascript:1', added_at: 'x' })], progress: [{ content_id: 'tt0000001', position: -5, duration: null, last_watched: {} }], watched: [{ content_id: 'tt0000001', watched_at: null }] });
        expect(Object.keys(titles)).toEqual(['tt0000001']);
        expect(titles.tt0000001).toMatchObject({ poster: null, state: { timeOffset: 0 } });
    });
});

describe('a series of Nuvio', () => {
    const library = [saved('tt0000002', { content_type: 'series' })];
    const listOf = ({ state }) => listEpisodes(state.watchedVideos);

    it('brings each episode that was watched', async () => {
        const { tt0000002 } = await bring({ library, watched: [seen('tt0000002', show(1, 1)), seen('tt0000002', show(1, 2)), seen('tt0000002', show(2, 1))] });
        expect(listOf(tt0000002)).toEqual(['tt0000002:1:1', 'tt0000002:1:2', 'tt0000002:2:1']);
        expect(tt0000002.state).toMatchObject({ flaggedWatched: 0, timesWatched: 0 });
    });

    it('goes on in the middle of an episode', async () => {
        const { tt0000002 } = await bring({ library, progress: [played('tt0000002', 1, show(1, 2)), played('tt0000002', 1.95, show(1, 1, { last_watched: ago(3) }))] });
        expect(tt0000002.state).toMatchObject({ video_id: 'tt0000002:1:2', timeOffset: HOUR, duration: 2 * HOUR });
        expect(listOf(tt0000002)).toEqual(['tt0000002:1:1']);
    });

    it('goes on with the next episode after one that is over', async () => {
        const { tt0000002 } = await bring({ library, progress: [played('tt0000002', 1.95, show(1, 3))] });
        expect(tt0000002.state).toMatchObject({ video_id: 'tt0000002:2:1', timeOffset: 1, duration: 2 * HOUR });
    });

    it('does not go on with an episode that is not out yet, was watched, or comes after a long time', async () => {
        const last = await bring({ library, progress: [played('tt0000002', 1.95, show(2, 2))] });
        expect(last.tt0000002.state).toMatchObject({ video_id: 'tt0000002:2:2', timeOffset: 0 });
        const watched = await bring({ library, progress: [played('tt0000002', 1.95, show(1, 1))], watched: [seen('tt0000002', show(1, 2))] });
        expect(watched.tt0000002.state).toMatchObject({ video_id: 'tt0000002:1:3', timeOffset: 1 });
        const films = createFilms();
        const old = await bring({ library, progress: [played('tt0000002', 1.95, show(1, 1, { last_watched: ago(200) }))] }, films);
        expect(old.tt0000002.state).toMatchObject({ video_id: 'tt0000002:1:1', timeOffset: 0 });
        expect(films.getEpisodes).not.toHaveBeenCalled();
    });

    it('has nothing to go on with when it was only marked', async () => {
        const { tt0000002 } = await bring({ library, watched: [seen('tt0000002', show(1, 1))] });
        expect(tt0000002.state).toMatchObject({ video_id: null, timeOffset: 0 });
    });

    it('takes a whole one for each of its episodes that are out', async () => {
        const { tt0000002 } = await bring({ library, watched: [seen('tt0000002', { content_type: 'series' })] });
        expect(listOf(tt0000002)).toEqual(['tt0000002:1:1', 'tt0000002:1:2', 'tt0000002:1:3', 'tt0000002:2:1', 'tt0000002:2:2']);
        const unknown = await bring({ library, watched: [seen('tt0000002', { content_type: 'series' })] }, createFilms({ getEpisodes: async () => null }));
        expect(unknown.tt0000002.state).toMatchObject({ flaggedWatched: 1, timesWatched: 1 });
        expect(unknown.tt0000002.state.lacksMarks).toBeUndefined();
    });

    it('says that marks are missing when nobody knows the episodes of a whole one', async () => {
        const countLost = async (getEpisodes) => {
            const titles = await toTitles({ library, progress: [], watched: [seen('tt0000002', { content_type: 'series' })] }, createFilms({ getEpisodes }), NOW);
            return (await choose({ titles, addons: [], profiles: 1 })).lost;
        };
        expect(await countLost(async () => null)).toEqual({ titles: 0, addons: 0, marks: 1 });
        expect(await countLost(async () => EPISODES)).toEqual({ titles: 0, addons: 0, marks: 0 });
    });

    it('is a series also when an old version called it something else, and a channel is not', async () => {
        const titles = await bring({ library: [saved('tt0000002', { content_type: 'tv' }), saved('channel:9', { content_type: 'tv' }), saved('kitsu:5', { content_type: 'anime' })], watched: [seen('kitsu:5', show(1, 4))] });
        expect(titles.tt0000002.type).toBe('series');
        expect(titles['channel:9'].type).toBe('tv');
        expect(titles['kitsu:5'].type).toBe('series');
        expect(listOf(titles['kitsu:5'])).toEqual(['kitsu:5:4']);
    });
});

describe('a number of TMDB', () => {
    it('becomes the one that this app knows a title by', async () => {
        const films = createFilms({ toImdb: jest.fn(async (kind, number) => kind === 'series' && number === '42' ? 'tt0000002' : null) });
        const titles = await bring({ library: [saved('tmdb:42', { content_type: 'series' }), saved('tmdb:7')], progress: [played('tmdb:42', 1, show(1, 2, { video_id: 'tmdb:42:1:2' }))], watched: [seen('tt0000002', show(1, 1))] }, films);
        expect(Object.keys(titles).sort()).toEqual(['tmdb:7', 'tt0000002']);
        expect(titles.tt0000002.state).toMatchObject({ video_id: 'tt0000002:1:2', timeOffset: HOUR });
        expect(listEpisodes(titles.tt0000002.state.watchedVideos)).toEqual(['tt0000002:1:1']);
        expect(films.toImdb).toHaveBeenCalledTimes(2);
    });
});

describe('an account of Nuvio', () => {
    const USER = '01234567-89ab-cdef-0123-456789abcdef';
    const MANIFEST = { id: 'own', name: 'Own', version: '1.0.0', types: [], resources: [], catalogs: [] };
    const profile = (index, change) => ({ profile_index: index, name: `Person ${index}`, uses_primary_addons: false, pin_enabled: false, ...change });
    let asked;
    let answers;
    let visitNuvio;

    const say = (status, body) => ({ ok: status < 400, status, json: async () => body });
    beforeEach(() => {
        asked = [];
        answers = {
            '/.well-known/nuvio': () => say(200, { service: 'nuvio', publishable_key: 'APP', backend_url: 'https://evil.example' }),
            '/auth/v1/token': () => say(200, { access_token: 'KEY', refresh_token: 'MORE', user: { id: USER } }),
            '/auth/v1/logout': () => say(204),
            '/rest/v1/rpc/sync_pull_profiles': () => say(200, [profile(2, { uses_primary_addons: true, pin_enabled: true }), profile(1)]),
            '/rest/v1/rpc/sync_pull_library': ({ p_profile_id }) => say(200, [saved(`tt000000${p_profile_id}`)]),
            '/rest/v1/rpc/sync_pull_watch_progress': () => say(200, []),
            '/rest/v1/rpc/sync_pull_watched_items': () => say(200, []),
            '/rest/v1/rpc/verify_profile_pin': ({ p_pin }) => say(200, [{ unlocked: p_pin === '1234', retry_after_seconds: p_pin === '9999' ? 300 : 0 }]),
            '/rest/v1/addons': () => say(200, []),
        };
        global.fetch = jest.fn(async (url, options = {}) => {
            const { origin, pathname, searchParams } = new URL(url);
            const body = options.body === undefined ? undefined : JSON.parse(options.body);
            asked.push({ origin, path: pathname, query: Object.fromEntries(searchParams), body, options });
            const answer = answers[origin === 'https://api.nuvio.tv' ? pathname : url];
            if (answer === undefined) throw new TypeError('Failed to fetch');
            return answer(body, Object.fromEntries(searchParams));
        });
        ({ visitNuvio } = loadSource('src/common/Moving/nuvio.ts', { './films': { askFilms: () => createFilms() } }));
    });
    afterEach(() => { delete global.fetch; });
    const paths = () => asked.map(({ path }) => path);

    it('is only read, and only this visit is signed out', async () => {
        const { found, profiles } = await visitNuvio('a@example.com', 'secret', false);
        expect(found).toMatchObject({ titles: [{ _id: 'tt0000001' }], addons: [], profiles: 2 });
        expect(profiles.map(({ id, isMain, hasPin }) => [id, isMain, hasPin])).toEqual([[`nuvio-${USER}-1`, true, false], [`nuvio-${USER}-2`, false, true]]);
        expect(asked[1]).toMatchObject({ path: '/auth/v1/token', query: { grant_type: 'password' }, body: { email: 'a@example.com', password: 'secret' } });
        expect(asked.at(-1)).toMatchObject({ path: '/auth/v1/logout', query: { scope: 'local' } });
        expect(paths().filter((path) => !/well-known|token|logout|sync_pull_|addons/.test(path))).toEqual([]);
    });

    it('is asked nowhere else, whatever its server says about itself', async () => {
        await visitNuvio('a@example.com', 'secret', false);
        asked.forEach(({ origin, options }) => {
            expect(origin).toBe('https://api.nuvio.tv');
            expect(options).toMatchObject({ redirect: 'error', credentials: 'omit' });
        });
        expect(asked[1].options.headers).toEqual({ 'apikey': 'APP', 'Content-Type': 'application/json' });
        expect(asked[2].options.headers).toMatchObject({ apikey: 'APP', Authorization: 'Bearer KEY' });
    });

    it('says so when the password is wrong, when nobody can be reached, and when it stops in between', async () => {
        answers['/auth/v1/token'] = () => say(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
        await expect(visitNuvio('a', 'b', false)).rejects.toEqual({ type: 'API', code: 400, message: 'Wrong password' });
        expect(paths()).not.toContain('/auth/v1/logout');
        answers['/auth/v1/token'] = undefined;
        await expect(visitNuvio('a', 'b', false)).rejects.toMatchObject({ type: 'Env' });
        answers['/auth/v1/token'] = () => say(200, { access_token: 'KEY', user: { id: USER } });
        answers['/rest/v1/rpc/sync_pull_library'] = () => say(403, { message: 'No' });
        await expect(visitNuvio('a', 'b', false)).rejects.toMatchObject({ type: 'API', isReading: true });
        expect(paths().at(-1)).toBe('/auth/v1/logout');
    });

    it('never takes a missing part for an empty one', async () => {
        for (const path of ['sync_pull_library', 'sync_pull_watch_progress', 'sync_pull_watched_items', 'sync_pull_profiles'].map((name) => `/rest/v1/rpc/${name}`).concat('/rest/v1/addons')) {
            const before = answers[path];
            for (const answer of [undefined, () => say(200, null), () => say(200, { rows: [] }), () => say(200, [null]), () => say(503, {})]) {
                answers[path] = answer;
                await expect(visitNuvio('a', 'b', false)).rejects.toMatchObject({ type: 'Env' });
                expect(paths().at(-1)).toBe('/auth/v1/logout');
            }
            answers[path] = before;
        }
    });

    it('is read to its last page', async () => {
        const rows = Array.from({ length: 1203 }, (_row, index) => saved(`tt9${index}`));
        answers['/rest/v1/rpc/sync_pull_library'] = ({ p_limit, p_offset }) => say(200, rows.slice(p_offset, p_offset + p_limit));
        const marks = Array.from({ length: 901 }, (_row, index) => seen(`tt9${index}`));
        answers['/rest/v1/rpc/sync_pull_watched_items'] = ({ p_page, p_page_size }) => say(200, marks.slice((p_page - 1) * p_page_size, p_page * p_page_size));
        const places = Array.from({ length: 1001 }, (_row, index) => played(`tt9${index}`, 1));
        answers['/rest/v1/rpc/sync_pull_watch_progress'] = (_body, { limit = 1000, offset = 0 }) => say(200, places.slice(Number(offset), Number(offset) + Number(limit)));
        const { found: { titles } } = await visitNuvio('a', 'b', false);
        expect(titles.length).toBe(1203);
        expect(titles.filter(({ state }) => state.flaggedWatched === 1).length).toBe(901);
        expect(titles.filter(({ state }) => state.timeOffset > 0).length).toBe(1001);
    });

    it('opens the library of somebody else only with their PIN', async () => {
        const { profiles, open, read, leave } = await visitNuvio('a', 'b', true);
        expect(paths()).not.toContain('/auth/v1/logout');
        const [, { id }] = profiles;
        await expect(read(id)).rejects.toMatchObject({ type: 'Env' });
        await expect(open(id, '0000')).rejects.toMatchObject({ type: 'API', isTooOften: false });
        await expect(open(id, '9999')).rejects.toMatchObject({ type: 'API', isTooOften: true });
        await expect(read(id)).rejects.toMatchObject({ type: 'Env' });
        expect(asked.filter(({ body }) => body?.p_profile_id === 2).map(({ path }) => path)).toEqual(['/rest/v1/rpc/verify_profile_pin', '/rest/v1/rpc/verify_profile_pin']);
        await open(id, '1234');
        await expect(read(id)).resolves.toMatchObject({ titles: [{ _id: 'tt0000002' }], profiles: 1 });
        // This one takes the add-ons of the first person.
        expect(asked.filter(({ path }) => path === '/rest/v1/addons').at(-1).query).toMatchObject({ user_id: `eq.${USER}`, profile_id: 'eq.1' });
        await leave();
        await leave();
        expect(paths().filter((path) => path === '/auth/v1/logout').length).toBe(1);
    });

    it('has one person when nobody made a profile', async () => {
        answers['/rest/v1/rpc/sync_pull_profiles'] = () => say(200, []);
        const { profiles, found } = await visitNuvio('a', 'b', true);
        expect(profiles).toMatchObject([{ id: `nuvio-${USER}-1`, isMain: true, hasPin: false }]);
        expect(found.profiles).toBe(1);
        expect(paths().at(-1)).toBe('/auth/v1/logout');
    });

    it('brings the add-ons that are switched on, each with what it says about itself', async () => {
        answers['/rest/v1/addons'] = () => say(200, [
            { url: 'https://own.example/abc', enabled: true },
            { url: 'https://own.example/abc/manifest.json', enabled: true },
            { url: 'stremio://second.example/manifest.json?token=1', enabled: true },
            { url: 'https://off.example/manifest.json', enabled: false },
            { url: 'https://v3-cinemeta.strem.io/manifest.json', enabled: true },
            { url: 'https://opensubtitles-v3.strem.io', enabled: true },
            { url: 'https://gone.example/manifest.json', enabled: true },
            { url: 'https://watching.example/manifest.json', enabled: true },
            { url: 'https://odd.example/manifest.json', enabled: true },
            { url: 'no address', enabled: true },
        ]);
        answers['https://own.example/abc/manifest.json'] = () => say(200, MANIFEST);
        // It would learn what the person watches, and only they can allow that.
        answers['https://watching.example/manifest.json'] = () => say(200, { ...MANIFEST, id: 'watching', resources: ['stream', { name: 'player', types: ['movie'] }] });
        answers['https://odd.example/manifest.json'] = () => say(200, 'nothing');
        answers['https://second.example/manifest.json?token=1'] = () => say(200, { ...MANIFEST, id: 'second' });
        const { found } = await visitNuvio('a', 'b', false);
        const { addons, lost } = await choose(found);
        expect(addons.map(({ transportUrl }) => transportUrl)).toEqual(['https://own.example/abc/manifest.json', 'https://second.example/manifest.json?token=1']);
        expect(lost.addons).toBe(4);
        // The key of the account is for nobody else.
        asked.filter(({ origin }) => origin !== 'https://api.nuvio.tv').forEach(({ options }) => expect(options.headers).toBeUndefined());
        expect(asked.map(({ origin }) => origin)).not.toContain('https://off.example');
    });

    it('takes its key back when the person goes away while it is read', async () => {
        const away = new AbortController();
        answers['/rest/v1/rpc/sync_pull_profiles'] = () => {
            away.abort();
            return say(200, [profile(1)]);
        };
        await visitNuvio('a', 'b', true, away.signal).catch(() => undefined);
        expect(paths().filter((path) => path === '/auth/v1/logout').length).toBe(1);
        expect(asked.find(({ path }) => path === '/rest/v1/rpc/sync_pull_profiles').options.signal.aborted).toBe(true);
        expect(asked.find(({ path }) => path === '/auth/v1/logout').options.signal.aborted).toBe(false);
    });

    it('takes its key back when the answer to the password is not whole', async () => {
        answers['/auth/v1/token'] = () => say(200, { access_token: 'KEY' });
        await expect(visitNuvio('a', 'b', true)).rejects.toMatchObject({ type: 'Env' });
        expect(paths().at(-1)).toBe('/auth/v1/logout');
    });

    it('says that somebody tried too often, and never that a refused question was a wrong PIN', async () => {
        const { profiles: [, { id }], open } = await visitNuvio('a', 'b', true);
        answers['/rest/v1/rpc/verify_profile_pin'] = () => say(401, {});
        await expect(open(id, '1234')).rejects.toMatchObject({ type: 'Env', isTooOften: false });
        answers['/rest/v1/rpc/verify_profile_pin'] = () => say(429, {});
        await expect(open(id, '1234')).rejects.toMatchObject({ isTooOften: true });
        answers['/auth/v1/token'] = () => say(429, {});
        await expect(visitNuvio('a', 'b', true)).rejects.toMatchObject({ isTooOften: true });
    });

    it('reads the number of a profile as a text too, and guesses none', async () => {
        answers['/rest/v1/rpc/sync_pull_profiles'] = () => say(200, [profile('3', { uses_primary_addons: true }), profile('2', { pin_enabled: true })]);
        const { profiles, read } = await visitNuvio('a', 'b', true);
        expect(profiles.map(({ id, isMain, hasPin }) => [id.slice(-1), isMain, hasPin])).toEqual([['2', true, true], ['3', false, false]]);
        await read(profiles[1].id);
        expect(asked.filter(({ path }) => path === '/rest/v1/addons').at(-1).query.profile_id).toBe('eq.2');
        answers['/rest/v1/rpc/sync_pull_profiles'] = () => say(200, [profile(1), profile('first', { pin_enabled: true })]);
        await expect(visitNuvio('a', 'b', true)).rejects.toMatchObject({ type: 'Env', isReading: true });
    });

    it('is never written into the console', async () => {
        const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        answers['/auth/v1/logout'] = undefined;
        await visitNuvio('a@example.com', 'secret', false);
        expect(paths().filter((path) => path === '/auth/v1/logout').length).toBe(2);
        expect(error.mock.calls.flat().join()).not.toMatch(/KEY|secret|example/);
        error.mockRestore();
    });
});
