// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, it, jest */

const loadSource = require('./loadSource');

// The few hooks that this one has, as React runs them: first the ends of all old effects, then the new ones.
const createReact = () => {
    const slots = [];
    let at = 0;
    let effects = [];
    const isSame = (before, now) => before !== undefined && now !== undefined && before.length === now.length && before.every((one, index) => Object.is(one, now[index]));
    const slot = (create) => slots[at++] ?? (slots[at - 1] = create());
    return {
        hooks: {
            useRef: (value) => slot(() => ({ current: value })),
            useMemo: (create, deps) => {
                const own = slot(() => ({}));
                if (!isSame(own.deps, deps)) Object.assign(own, { deps, value: create() });
                return own.value;
            },
            useEffect: (run, deps) => {
                const own = slot(() => ({}));
                if (!isSame(own.deps, deps)) effects.push({ own, run, deps });
            },
        },
        render: (body) => {
            at = 0;
            body();
            const now = effects;
            effects = [];
            now.forEach(({ own }) => own.end?.());
            now.forEach(({ own, run, deps }) => Object.assign(own, { deps, end: run() }));
        },
        end: () => slots.forEach((own) => own.end?.()),
    };
};

const FILM = { id: 'tt0068646', type: 'movie', name: 'The Godfather', releaseInfo: '1972', videos: [] };
const EPISODES = { id: 'tt0944947', type: 'series', name: 'Game of Thrones', releaseInfo: '2011', videos: [{ id: 'a', season: 1, episode: 1 }, { id: 'b', season: 1, episode: 2 }] };
const HOUR = 60 * 60 * 1000;

describe('what the player tells Trakt', () => {
    let react;
    let said;
    let profile;
    let tick;
    let time;
    let leave;
    let useTraktReport;
    const clock = { time: () => time, subscribeTime: (listener) => { tick = listener; return () => { tick = null; }; } };
    const createSession = (isDone = false) => ({ hasPlayed: () => true, isDone: () => isDone });

    const show = (content, id, session, live = false) => react.render(() => useTraktReport.default({
        clock, session, live,
        player: { selected: { streamRequest: { path: { id } } }, metaItem: { type: 'Ready', content } },
        videoState: { paused: false, duration: HOUR },
    }));
    const play = (from, seconds) => {
        for (let second = 0; second <= seconds; second++) {
            time = from + second * 1000;
            tick?.();
        }
    };

    beforeEach(() => {
        react = createReact();
        said = [];
        profile = { auth: null };
        jest.spyOn(Date, 'now').mockReturnValue(0);
        global.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
        global.window = { addEventListener: (_name, listener) => { leave = listener; }, removeEventListener: () => { leave = null; } };
        const { createReport } = loadSource('src/common/Trakt/report.ts');
        useTraktReport = loadSource('src/routes/Player/useTraktReport.ts', {
            'react': react.hooks,
            'stremio/common': { useProfile: () => profile, useLiveRef: (value) => ({ current: value }) },
            'stremio/common/Trakt': {
                createReport,
                isTraktAuthenticated: ({ auth }) => auth?.old === true,
                useTraktPerson: () => profile.auth?.id ?? 'main',
                tellTrakt: (person, { action, imdb, number, progress }, isLeaving) => said.push([person, action, number ?? imdb, Math.round(progress), isLeaving]),
            },
        });
    });

    afterEach(() => jest.restoreAllMocks());

    it('goes on with the same title when another source takes over', () => {
        show(FILM, 'tt0068646', createSession());
        play(0.8 * HOUR, 60);
        show(FILM, 'tt0068646', createSession());
        play(0.82 * HOUR, 60);
        expect(said.map(([, action]) => action)).toEqual(['start']);
        react.end();
        expect(said.map(([, action, , progress]) => [action, progress])).toEqual([['start', 81], ['stop', 84]]);
    });

    it('asks the episode before how it ended, and not the new one', () => {
        show(EPISODES, 'a', createSession(true));
        play(0.7 * HOUR, 60);
        show(EPISODES, 'b', createSession(false));
        play(0, 60);
        react.end();
        expect(said.map(([, action, number, progress]) => [action, number, progress])).toEqual([['start', 1, 71], ['stop', 1, 90], ['start', 2, 1], ['stop', 2, 2]]);
    });

    it('tells the end at once when the page goes away, and only once', () => {
        show(FILM, 'tt0068646', createSession());
        play(0, 60);
        leave();
        react.end();
        expect(said.map(([, action, , , isLeaving]) => [action, isLeaving])).toEqual([['start', false], ['stop', true]]);
    });

    it('is for the profile that watches', () => {
        profile = { auth: { id: '5f0c3a1b2d4e6f708192a3b4' } };
        show(FILM, 'tt0068646', createSession());
        play(0, 60);
        profile = { auth: { id: '5f0c3a1b2d4e6f708192a3b5' } };
        show(FILM, 'tt0068646', createSession());
        play(0.2 * HOUR, 60);
        expect(said.map(([person, action]) => [person.slice(-1), action])).toEqual([['4', 'start'], ['4', 'stop'], ['5', 'start']]);
    });

    it('leaves it to the servers of Stremio where they do it already, and says nothing about a channel', () => {
        profile = { auth: { old: true } };
        show(FILM, 'tt0068646', createSession());
        play(0, 60);
        profile = { auth: null };
        show(FILM, 'tt0068646', createSession(), true);
        play(0, 60);
        react.end();
        expect(said).toEqual([]);
    });
});
