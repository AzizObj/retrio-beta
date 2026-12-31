// Copyright (C) 2026 The Noir Authors

/* global beforeEach, describe, expect, it, jest */

const loadSource = require('./loadSource');

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const SHOW = 'show';
const EPISODES = ['show:1:1', 'show:1:2', 'show:1:3', 'show:1:4'];
const [E1, E2, E3, E4] = EPISODES;
const FILM = 'film';
const LENGTH = 24 * MINUTE;

// What the page has outside of a test.
const storage = new Map();
// How many entries fit.
let room = Infinity;
global.window = { addEventListener: () => undefined };
global.localStorage = new Proxy({
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => {
        if (!storage.has(key) && storage.size >= room) throw new Error('QuotaExceededError');
        storage.set(key, value);
    },
    removeItem: (key) => { storage.delete(key); },
}, {
    ownKeys: () => [...storage.keys()],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
});

const { NO_PLACE, finishPlaces, forgetTitle, getPlaces, savePlace, setAccount, setPlaces } = loadSource('src/common/WatchProgress/places.ts');
const { estimateCredits, getLibraryDuration, getMinutesLeft, getPercent, getStartTime, isOver } = loadSource('src/common/WatchProgress/rules.ts');
const { parseRuntime } = loadSource('src/common/format.ts');
const { followLibrary, getCardPlace } = loadSource('src/common/WatchProgress/library.ts');
const { createFreeSession, createWatchSession } = loadSource('src/routes/Player/watchSession.ts');
const { default: getPreviousVideo } = loadSource('src/routes/Player/getPreviousVideo.ts');
const { default: getEpisodeToPlay } = loadSource('src/routes/Details/getEpisodeToPlay.ts');

let now = 0;
jest.spyOn(Date, 'now').mockImplementation(() => now);
// Only for the code of the app: jest measures with the real one.
Object.defineProperty(global, 'performance', { value: { now: () => now } });

const getNext = (videoId) => videoId === FILM ? null : EPISODES[EPISODES.indexOf(videoId) + 1] ?? null;

// The rules of the player in stremio-core for one title. `saved` is what is on the disk and in the account.
const createCore = () => {
    const watched = new Set();
    let selected = null;
    let item = null;
    let saved = null;
    let savedAt = -Infinity;
    let marked = false;

    // Every save makes the core read the title again, and then it resets the place in any other episode.
    const save = () => {
        if (JSON.stringify(item) === JSON.stringify(saved)) return;
        saved = { ...item };
        resetOther();
    };
    const resetOther = () => {
        if (item.videoId !== null && item.videoId !== selected) {
            item.time = getNext(selected) === null ? 0 : 1;
            save();
        }
    };
    const saveSometimes = () => {
        if (now - savedAt >= 3 * MINUTE) {
            savedAt = now;
            save();
        }
    };
    const seek = (time, duration) => {
        Object.assign(item, { time, duration });
        saveSometimes();
    };
    return {
        load: (videoId) => {
            selected = videoId;
            marked = false;
            item = saved === null ? { videoId: null, time: 0, duration: 0 } : { ...saved };
            resetOther();
        },
        unload: () => {
            if (marked || item.time > item.duration * 0.9) {
                item.time = 0;
                if (getNext(selected) !== null) Object.assign(item, { videoId: getNext(selected), time: 1 });
            }
            saved = { ...item };
            selected = item = null;
        },
        crash: () => { selected = item = null; },
        // Another device was here.
        sync: (change) => { saved = { ...saved, ...change }; },
        getSaved: () => saved,
        getItem: () => item && { videoId: item.videoId, time: item.time, watched: watched.has(item.videoId) },
        isWatched: (videoId) => watched.has(videoId),
        library: {
            timeChanged: (time, duration) => {
                item.videoId = selected;
                if (time > item.time) Object.assign(item, { time, duration });
                saveSometimes();
            },
            seek,
            // Twice, like the player does it: the core takes the first one back when it saves it.
            restore: (time, duration) => {
                seek(time, duration);
                seek(time, duration);
            },
            markAsWatched: () => {
                watched.add(selected);
                marked = true;
                save();
            },
            goOn: () => {
                item.time = getNext(selected) === null ? 0 : 1;
                save();
            },
            save,
        },
    };
};

// The player of the app: `open`, `play` and `next` like a person does it, and `leave` goes back to the page before.
const createPlayer = (core, titleId = SHOW) => {
    let session = null;
    let started = false;
    let videoId = null;
    let duration = LENGTH;
    let outro = null;

    const getDetails = () => {
        const next = getNext(videoId);
        return {
            item: core.getItem(),
            label: videoId,
            watched: core.isWatched(videoId),
            runtime: titleId === FILM ? 200 * MINUTE : LENGTH,
            outro,
            next: next && { id: next, link: `#/player/${next}`, label: next, watched: core.isWatched(next) },
        };
    };
    const player = {
        open: (id, options = {}) => {
            session?.settle();
            core.load(id);
            videoId = id;
            started = false;
            ({ duration = LENGTH, outro = null } = options);
            session = createWatchSession({ titleId, videoId, isFilm: titleId === FILM, link: `#/player/${id}`, library: core.library }, getDetails());
            return session.startTime;
        },
        play: (from, to) => {
            // The video can play for a moment before the player knows how long it is.
            if (!started) session.tick(from, null);
            started = true;
            for (let time = from; time <= to; time += SECOND) {
                now += SECOND;
                session.update(getDetails());
                session.tick(time, duration);
            }
        },
        seek: (time) => session.seek(time, duration),
        pause: () => {
            session.pause();
            core.library.save(true);
        },
        goOn: () => session.goOn(false),
        next: () => {
            player.goOn();
            return player.open(getNext(videoId));
        },
        end: () => session.goOn(true),
        leave: () => {
            session.update(getDetails());
            session.settle();
            core.unload();
            session = null;
        },
        crash: () => {
            core.crash();
            session = null;
        },
    };
    return player;
};

let core;
let player;

beforeEach(() => {
    setAccount(null);
    [SHOW, FILM].forEach((titleId) => setPlaces(titleId, {}));
    storage.clear();
    now = 1000 * DAY;
    core = createCore();
    player = createPlayer(core);
});

const watch = (videoId, from, to, options) => {
    player.open(videoId, options);
    player.play(from, to);
    player.leave();
};

describe('continue watching', () => {
    it('goes on from the second where the person left', () => {
        watch(E1, 0, 9 * MINUTE);
        expect(core.getSaved()).toMatchObject({ videoId: E1, time: 9 * MINUTE });
        expect(player.open(E1)).toBe(9 * MINUTE);
    });

    it('keeps a place in every episode', () => {
        watch(E1, 0, 9 * MINUTE);
        watch(E3, 0, 5 * MINUTE);
        expect(core.getSaved()).toMatchObject({ videoId: E3, time: 5 * MINUTE });
        expect(player.open(E1)).toBe(9 * MINUTE);
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E3, time: 5 * MINUTE });
        expect(player.open(E3)).toBe(5 * MINUTE);
    });

    it('stays on the episode when another one does not play', () => {
        watch(E1, 0, 9 * MINUTE);
        player.open(E2);
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E1, time: 9 * MINUTE });
        expect(player.open(E1)).toBe(9 * MINUTE);
    });

    it('stays on the episode after a short look at another one', () => {
        watch(E1, 0, 9 * MINUTE);
        watch(E4, 0, 20 * SECOND);
        expect(core.getSaved()).toMatchObject({ videoId: E1, time: 9 * MINUTE });
        expect(getPlaces(SHOW)[E4]).toBeUndefined();
        watch(E4, 0, 40 * SECOND);
        expect(core.getSaved()).toMatchObject({ videoId: E4, time: 40 * SECOND });
    });

    it('keeps the place of a short look when the person jumped to it', () => {
        watch(E1, 0, 9 * MINUTE);
        player.open(E3);
        player.play(0, 5 * SECOND);
        player.seek(10 * MINUTE);
        player.play(10 * MINUTE, 10 * MINUTE + 5 * SECOND);
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E1, time: 9 * MINUTE });
        expect(player.open(E3)).toBe(10 * MINUTE + 5 * SECOND);
    });

    it('goes to the next episode after the end, without a source for it', () => {
        player.open(E1);
        player.play(0, LENGTH);
        player.end();
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E2, time: 1 });
        expect(getPlaces(SHOW)[E1].time).toBe(0);
        expect(getPlaces(SHOW)[E2]).toMatchObject({ time: 0, link: `#/player/${E2}` });
        expect(player.open(E1)).toBe(0);
    });

    it('is on the next episode when it starts by itself, also when its source does not play', () => {
        player.open(E1);
        player.play(0, LENGTH);
        player.end();
        player.open(E2);
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E2, time: 1 });
    });

    it('marks an episode as watched that the person saw in two parts', () => {
        watch(E1, 0, 12 * MINUTE);
        watch(E3, 0, MINUTE);
        player.open(E1);
        player.play(12 * MINUTE, LENGTH);
        expect(core.isWatched(E1)).toBe(false);
        player.end();
        expect(core.isWatched(E1)).toBe(true);
        expect(core.isWatched(E3)).toBe(false);
    });

    it('moves on when the person leaves in the credits, and still knows the place until they go on', () => {
        watch(E1, 0, 22 * MINUTE);
        expect(core.getSaved()).toMatchObject({ videoId: E2, time: 1 });
        expect(core.isWatched(E1)).toBe(true);
        expect(player.open(E1)).toBe(22 * MINUTE);
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E2, time: 1 });
        watch(E2, 0, MINUTE);
        expect(player.open(E1)).toBe(0);
    });

    it('believes the known start of the credits', () => {
        watch(E1, 0, 22.5 * MINUTE, { outro: 23 * MINUTE });
        expect(core.getSaved()).toMatchObject({ videoId: E1 });
        expect(player.open(E1)).toBe(22.5 * MINUTE);
        player.leave();
        watch(E3, 0, 20 * MINUTE, { outro: 20 * MINUTE });
        expect(core.getSaved()).toMatchObject({ videoId: E4, time: 1 });
        expect(player.open(E3)).toBe(0);
    });

    it('does not lose an episode when the person goes on in the middle of it', () => {
        player.open(E1);
        player.play(0, 9 * MINUTE);
        expect(player.next()).toBe(0);
        player.play(0, 10 * SECOND);
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E1, time: 9 * MINUTE });
        watch(E2, 0, MINUTE);
        expect(core.getSaved()).toMatchObject({ videoId: E2, time: MINUTE });
        expect(player.open(E1)).toBe(9 * MINUTE);
    });

    it('keeps the place when the person goes on in the middle and finds no source', () => {
        player.open(E1);
        player.play(0, 9 * MINUTE);
        player.goOn();
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E1, time: 9 * MINUTE });
    });

    it('is done with an episode when the person goes on near its end', () => {
        player.open(E1);
        player.play(0, 20 * MINUTE);
        player.next();
        player.play(0, 10 * SECOND);
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E2, time: 10 * SECOND });
        expect(core.isWatched(E1)).toBe(true);
        expect(player.open(E1)).toBe(0);
    });

    it('moves on after an episode that the person saw before', () => {
        watch(E1, 0, LENGTH);
        watch(E2, 0, LENGTH);
        expect(core.getSaved()).toMatchObject({ videoId: E3 });
        player.open(E1);
        player.play(0, LENGTH);
        player.end();
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E2, time: 1 });
        player.open(E2);
        player.play(0, LENGTH - 5 * SECOND);
        player.goOn();
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E3, time: 1 });
    });

    it('goes back to the episode before and returns', () => {
        watch(E1, 0, LENGTH);
        player.open(E2);
        player.play(0, 6 * MINUTE);
        player.open(E1);
        player.play(0, 10 * SECOND);
        expect(player.open(E2)).toBe(6 * MINUTE);
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E2, time: 6 * MINUTE });
    });

    it('loses a few seconds at most when the app is closed by force', () => {
        player.open(E1);
        player.play(0, LENGTH);
        player.end();
        player.open(E2);
        player.play(0, 5 * MINUTE);
        player.crash();
        expect(core.getSaved()).toMatchObject({ videoId: E2 });
        const start = player.open(E2);
        expect(start).toBeGreaterThanOrEqual(5 * MINUTE - 5 * SECOND);
        expect(start).toBeLessThanOrEqual(5 * MINUTE);
    });

    it('goes back only when the person does', () => {
        watch(E1, 0, 9 * MINUTE);
        watch(E1, 0, MINUTE);
        expect(player.open(E1)).toBe(9 * MINUTE);
        player.seek(2 * MINUTE);
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E1, time: 2 * MINUTE });
        expect(player.open(E1)).toBe(2 * MINUTE);
    });

    it('goes back with the person also when the app is closed by force right after it', () => {
        watch(E1, 0, 9 * MINUTE);
        player.open(E1);
        player.play(9 * MINUTE, 9 * MINUTE);
        player.seek(2 * MINUTE);
        player.crash();
        expect(core.getSaved()).toMatchObject({ videoId: E1, time: 9 * MINUTE });
        expect(player.open(E1)).toBe(2 * MINUTE);
    });

    it.each([
        ['25 seconds, which the player does not tell', 25 * SECOND, null],
        ['100 seconds', 100 * SECOND, 100 * SECOND],
    ])('does not take a notice of %s for the first episode', (_, end, duration) => {
        player.open(E1, { duration });
        player.play(0, end);
        expect(player.end()).toBe(false);
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E1, time: 0 });
        expect(core.isWatched(E1)).toBe(false);
        expect(getPlaces(SHOW)).toEqual({});
    });

    it('keeps everything when the source only has a short notice', () => {
        watch(E1, 0, 9 * MINUTE);
        player.open(E1, { duration: 30 * SECOND });
        player.play(0, 30 * SECOND);
        expect(player.end()).toBe(false);
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E1, time: 9 * MINUTE });
        expect(core.isWatched(E1)).toBe(false);
        player.open(E2, { duration: 30 * SECOND });
        player.play(0, 30 * SECOND);
        expect(player.end()).toBe(false);
        player.leave();
        expect(core.getSaved()).toMatchObject({ videoId: E1, time: 9 * MINUTE });
        expect(getPlaces(SHOW)[E2]).toBeUndefined();
    });

    it('does not take a source that breaks for the end', () => {
        player.open(E1);
        player.play(0, 20 * MINUTE);
        expect(player.end()).toBe(false);
        player.play(20 * MINUTE, LENGTH);
        expect(player.end()).toBe(true);
    });

    it('follows another device that went on or went back', () => {
        watch(E1, 0, 9 * MINUTE);
        core.sync({ time: 15 * MINUTE });
        expect(player.open(E1)).toBe(15 * MINUTE);
        player.play(15 * MINUTE, 16 * MINUTE);
        player.leave();
        core.sync({ time: 4 * MINUTE });
        expect(player.open(E1)).toBe(4 * MINUTE);
        player.leave();
        core.sync({ videoId: E3, time: 7 * MINUTE });
        expect(player.open(E3)).toBe(7 * MINUTE);
    });

    it('follows another device after the app was closed by force', () => {
        player.open(E1);
        player.play(0, 5 * MINUTE);
        player.pause();
        player.crash();
        core.sync({ time: 3 * MINUTE });
        expect(player.open(E1)).toBe(3 * MINUTE);
        player.play(3 * MINUTE, 5 * MINUTE);
        player.crash();
        core.sync({ time: 10 * MINUTE });
        expect(player.open(E1)).toBe(10 * MINUTE);
    });

    it('keeps the place of a video that never tells how long it is', () => {
        watch(E1, 0, 9 * MINUTE, { duration: null });
        expect(core.getSaved()).toMatchObject({ videoId: E1, time: 9 * MINUTE + 1 });
        expect(player.open(E1)).toBe(9 * MINUTE);
    });

    it('does not forget a film in its last minutes, and starts it again after some days', () => {
        player = createPlayer(core, FILM);
        watch(FILM, 0, 181 * MINUTE, { duration: 200 * MINUTE });
        expect(core.getSaved()).toMatchObject({ videoId: FILM, time: 181 * MINUTE + 1 });
        expect(player.open(FILM)).toBe(181 * MINUTE);
        player.play(181 * MINUTE, 190 * MINUTE);
        player.leave();
        expect(core.getSaved()).toMatchObject({ time: 0 });
        expect(player.open(FILM)).toBe(190 * MINUTE);
        player.leave();
        expect(core.getSaved()).toMatchObject({ time: 0 });
    });

    it('forgets a film after its end', () => {
        player = createPlayer(core, FILM);
        player.open(FILM);
        player.play(0, LENGTH);
        player.end();
        player.leave();
        expect(core.getSaved()).toMatchObject({ time: 0 });
        expect(getPlaces(FILM)).toEqual({});
    });
});

describe('a video without a title', () => {
    it('tells the core the time, and goes on from it when the source loads again', () => {
        const library = { timeChanged: jest.fn(), seek: jest.fn() };
        const session = createFreeSession(false, library);
        session.tick(5 * MINUTE, LENGTH);
        session.seek(8 * MINUTE, LENGTH);
        expect(library.timeChanged).toHaveBeenCalledWith(5 * MINUTE, LENGTH);
        expect(library.seek).toHaveBeenCalledWith(8 * MINUTE, LENGTH);
        expect(session.getTime()).toBe(8 * MINUTE);
        expect(session.goOn(true)).toBe(false);
        session.tick(LENGTH, LENGTH);
        expect(session.goOn(true)).toBe(true);
    });

    it('starts a channel at the live moment again', () => {
        const session = createFreeSession(true, { timeChanged: () => undefined });
        session.tick(5 * MINUTE, null);
        expect(session.getTime()).toBe(0);
    });
});

describe('the places on this device', () => {
    const at = (time, updated = now) => ({ ...NO_PLACE, time, duration: LENGTH, updated });

    it('say how far and how long', () => {
        expect(getPercent(at(6 * MINUTE))).toBe(25);
        expect(getPercent({ time: 5, duration: 0 })).toBe(0);
        expect(getMinutesLeft(at(6.5 * MINUTE))).toBe(18);
        expect(getMinutesLeft(at(0))).toBeNull();
    });

    it('know the credits of short and long videos', () => {
        expect(estimateCredits(0, false)).toBeNull();
        expect(estimateCredits(24 * MINUTE, false)).toBeCloseTo(21.6 * MINUTE);
        expect(estimateCredits(60 * MINUTE, false)).toBe(57.5 * MINUTE);
        expect(estimateCredits(200 * MINUTE, true)).toBe(188 * MINUTE);
        expect(isOver({ time: 5, credits: null })).toBe(false);
        expect(getLibraryDuration({ time: 190 * MINUTE, duration: 200 * MINUTE }, false) * 0.9).toBeGreaterThan(190 * MINUTE);
        expect(getLibraryDuration({ time: 100 * MINUTE, duration: 200 * MINUTE }, true) * 0.9).toBeLessThan(100 * MINUTE);
    });

    it('are kept apart for every account', () => {
        setAccount('first');
        savePlace(SHOW, E1, at(MINUTE));
        setAccount('second');
        expect(getPlaces(SHOW)).toEqual({});
        setAccount('first');
        expect(getPlaces(SHOW)[E1].time).toBe(MINUTE);
        setAccount(null);
        setAccount('first');
        expect(getPlaces(SHOW)).toEqual({});
        expect(storage.size).toBe(0);
    });

    it('never break a page with a damaged entry', () => {
        storage.set('watch-progress:guest:damaged', '{"a":');
        storage.set('watch-progress:guest:odd', JSON.stringify({ a: null, b: { time: 'x' }, c: at(MINUTE) }));
        expect(getPlaces('damaged')).toEqual({});
        expect(Object.keys(getPlaces('odd'))).toEqual(['c']);
    });

    it('end with a mark as watched', () => {
        savePlace(SHOW, E1, at(MINUTE));
        savePlace(SHOW, E2, at(2 * MINUTE));
        finishPlaces(SHOW, [E1, E3]);
        expect(getPlaces(SHOW)).toMatchObject({ [E1]: { time: 0, watched: true }, [E2]: { time: 2 * MINUTE, watched: false } });
        expect(getPlaces(SHOW)[E3]).toBeUndefined();
        finishPlaces(SHOW);
        expect(getPlaces(SHOW)[E2]).toMatchObject({ time: 0, watched: true });
        // The library answers a moment later, and has the old place until then.
        const state = { video_id: E2, timeOffset: 2 * MINUTE, duration: LENGTH, lastWatched: new Date(now).toISOString() };
        expect(followLibrary(getPlaces(SHOW), { isFilm: false, videos: [], state })).toBe(getPlaces(SHOW));
    });

    it('forget the credits after some days', () => {
        const credits = { ...at(23 * MINUTE), credits: 22 * MINUTE };
        storage.set('watch-progress:guest:old', JSON.stringify({ a: { ...credits, updated: now - 4 * DAY }, b: { ...credits, updated: now - DAY } }));
        expect(getPlaces('old')).toMatchObject({ a: { time: 0 }, b: { time: 23 * MINUTE } });
    });

    it('stay a small number', () => {
        for (let index = 0; index < 30; index++) savePlace(SHOW, `episode ${index}`, at(MINUTE, index));
        expect(Object.keys(getPlaces(SHOW))).toHaveLength(24);
        expect(getPlaces(SHOW)['episode 29']).toBeDefined();
        for (let index = 0; index < 350; index++) savePlace(`title ${index}`, E1, at(MINUTE, SECOND + index));
        expect(storage.size).toBe(300);
        expect(getPlaces('title 349')[E1]).toBeDefined();
        expect(getPlaces('title 0')[E1]).toBeUndefined();
    });

    it('give up the oldest titles when the storage is full, and keep the one that plays', () => {
        storage.set('something else', 'stays');
        room = 4;
        for (let index = 0; index < 6; index++) savePlace(`title ${index}`, E1, at(MINUTE, index));
        expect([...storage.keys()]).toEqual(['something else', 'title 3', 'title 4', 'title 5'].map((name, index) => index === 0 ? name : `watch-progress:guest:${name}`));

        // Nothing left to give up: the place still counts until the app closes.
        const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        room = 1;
        savePlace('title 9', E1, at(MINUTE));
        expect([...storage.keys()]).toEqual(['something else']);
        expect(getPlaces('title 9')[E1].time).toBe(MINUTE);
        expect(error).toHaveBeenCalledTimes(1);
        error.mockRestore();
        room = Infinity;
    });
});

describe('the library of a title', () => {
    const at = (time, change) => ({ ...NO_PLACE, time, duration: LENGTH, updated: now, ...change });
    const getTitle = (state, watched = []) => ({
        isFilm: false,
        videos: EPISODES.map((id, index) => ({ id, season: 1, episode: index + 1, watched: watched.includes(id) })),
        state: { video_id: E1, timeOffset: 0, duration: LENGTH, lastWatched: new Date(now).toISOString(), ...state },
    });
    const later = { lastWatched: new Date(1000 * DAY + 10 * MINUTE).toISOString() };

    it('brings the place of another device', () => {
        expect(followLibrary({}, getTitle({ timeOffset: 9 * MINUTE }))[E1]).toMatchObject({ time: 9 * MINUTE, duration: LENGTH, label: 'S1 E1' });
        expect(followLibrary({ [E1]: at(MINUTE, { link: '#/a' }) }, getTitle({ timeOffset: 9 * MINUTE, ...later }))[E1])
            .toMatchObject({ time: 9 * MINUTE, link: '#/a' });
    });

    it('changes nothing when this device was the last one', () => {
        const places = { [E1]: at(9 * MINUTE), [E2]: at(MINUTE) };
        expect(followLibrary(places, getTitle({ timeOffset: 4 * MINUTE }))).toBe(places);
        expect(followLibrary(places, getTitle({ timeOffset: 1, ...later }))).toBe(places);
        expect(followLibrary(places, getTitle({ video_id: null }))).toBe(places);
    });

    it('is done with an episode that somebody marked as watched', () => {
        const places = { [E1]: at(9 * MINUTE), [E2]: at(MINUTE), [E3]: at(MINUTE, { watched: true }) };
        const followed = followLibrary(places, getTitle({ video_id: E4 }, [E1, E3]));
        expect(followed).toMatchObject({ [E1]: { time: 0, watched: true }, [E2]: { time: MINUTE }, [E3]: { time: MINUTE } });
    });

    it('is done with a film that was finished on another device, not with one that was left in its credits here', () => {
        const film = { ...getTitle({ video_id: FILM }), isFilm: true, videos: [] };
        const places = { [FILM]: at(22 * MINUTE) };
        expect(followLibrary(places, film)).toBe(places);
        expect(followLibrary(places, { ...film, state: { ...film.state, ...later } })[FILM].time).toBe(0);
    });

    it('tells a card how to go on', () => {
        const card = { progress: 25, videoId: E1, link: null };
        expect(getCardPlace(card, {})).toEqual({ label: 'S1 E1', percent: 25, minutesLeft: null, link: null });
        expect(getCardPlace(card, { [E1]: at(6 * MINUTE, { label: 'S1 E1', link: '#/a' }) })).toEqual({ label: 'S1 E1', percent: 25, minutesLeft: 18, link: '#/a' });
        expect(getCardPlace({ ...card, progress: 50 }, { [E1]: at(6 * MINUTE) })).toMatchObject({ percent: 50, minutesLeft: 12 });
        expect(getCardPlace({ ...card, progress: 0.0001 }, {})).toMatchObject({ percent: 0, minutesLeft: null });
        expect(getCardPlace({ ...card, videoId: FILM }, {}).label).toBeNull();
    });

    it('shows on a card the time that another device went back to', () => {
        const card = { progress: 25, videoId: E1, link: null };
        expect(getCardPlace(card, { [E1]: at(18 * MINUTE, { reached: 20 * MINUTE }) })).toMatchObject({ percent: 25, minutesLeft: 18 });
    });

    it('shows the same place for a film in its last minutes', () => {
        const film = at(195 * MINUTE, { duration: 200 * MINUTE });
        const progress = 195 * MINUTE / getLibraryDuration(film, false) * 100;
        expect(getCardPlace({ progress, videoId: FILM, link: null }, { [FILM]: film })).toMatchObject({ percent: 97.5, minutesLeft: 5 });
    });
});

describe('start time and forgotten titles', () => {
    const place = { ...NO_PLACE, time: 8 * MINUTE, reached: 10 * MINUTE, updated: 5 * MINUTE };

    it('uses a newer account time whether it went on or back', () => {
        expect(getStartTime(place, 12 * MINUTE, place.updated + MINUTE + 1)).toBe(12 * MINUTE);
        expect(getStartTime(place, 4 * MINUTE, place.updated + MINUTE + 1)).toBe(4 * MINUTE);
    });

    it('keeps today’s result for an older or close account time, an unknown timestamp, and a glance', () => {
        expect(getStartTime(place, 12 * MINUTE, place.updated + MINUTE)).toBe(12 * MINUTE);
        expect(getStartTime(place, 4 * MINUTE, place.updated + MINUTE)).toBe(place.time);
        expect(getStartTime(place, 12 * MINUTE, place.updated - MINUTE)).toBe(12 * MINUTE);
        expect(getStartTime(place, 12 * MINUTE)).toBe(12 * MINUTE);
        expect(getStartTime(place, SECOND - 1, place.updated + DAY)).toBe(place.time);
    });

    it('starts a film from the beginning after another device finished it, and keeps an episode that was only opened', () => {
        expect(getStartTime(place, 0, place.updated + DAY, true)).toBe(0);
        expect(getStartTime(place, 0, place.updated + MINUTE, true)).toBe(place.time);
        expect(getStartTime(place, 0, 0, true)).toBe(place.time);
        expect(getStartTime(place, 1, place.updated + DAY, false)).toBe(place.time);
    });

    it('forgets all places for one title only', () => {
        setPlaces('forget-me', { a: { ...NO_PLACE, time: MINUTE }, b: { ...NO_PLACE, time: 2 * MINUTE } });
        setPlaces('keep-me', { c: { ...NO_PLACE, time: 3 * MINUTE } });
        forgetTitle('forget-me');
        expect(getPlaces('forget-me')).toEqual({});
        expect(getPlaces('keep-me').c.time).toBe(3 * MINUTE);
        expect([...storage.keys()].some((key) => key.endsWith(':forget-me'))).toBe(false);
    });
});

describe('the episodes around the one that plays', () => {
    const videos = [[1, 1, true], [1, 2, true], [2, 1], [2, 2], [0, 1], [0, 2]].map(([season, episode, watched = false]) => {
        return { id: `${season}:${episode}`, season, episode, watched, upcoming: false };
    });
    const at = (time) => ({ ...NO_PLACE, time });

    it('know the one before, without going from the specials to the last season', () => {
        expect(getPreviousVideo(videos, '2:1').id).toBe('1:2');
        expect(getPreviousVideo(videos, '0:2').id).toBe('0:1');
        ['1:1', '0:1', 'unknown', undefined].forEach((id) => expect(getPreviousVideo(videos, id)).toBeNull());
    });

    it('know the one to go on with', () => {
        expect(getEpisodeToPlay(videos, '2:1', {}).id).toBe('2:1');
        expect(getEpisodeToPlay(videos, '1:1', {}).id).toBe('2:1');
        expect(getEpisodeToPlay(videos, '1:1', { '1:1': at(MINUTE) }).id).toBe('1:1');
        expect(getEpisodeToPlay(videos, null, {}).id).toBe('2:1');
        expect(getEpisodeToPlay(videos.map((video) => ({ ...video, watched: video.season !== 0 })), '2:2', {})).toBeNull();
        expect(getEpisodeToPlay([], null, {})).toBeNull();
    });
});

describe('the length of a video', () => {
    it('is read from the words of an addon', () => {
        expect(['24 min', '1h 42min', '2h', '136', '45m', '1 hr 30 mins'].map((text) => parseRuntime(text) / MINUTE)).toEqual([24, 102, 120, 136, 45, 90]);
        expect([null, undefined, '', 'TBA', '24 دقيقة'].map(parseRuntime)).toEqual([0, 0, 0, 0, 0]);
    });
});
