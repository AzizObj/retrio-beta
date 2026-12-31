// Copyright (C) 2026 The Noir Authors

/* global beforeEach, describe, expect, it, jest */

const loadSource = require('./loadSource');

const storage = new Map();
global.window = { addEventListener: () => undefined };
global.localStorage = new Proxy({
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => { storage.set(key, value); },
    removeItem: (key) => { storage.delete(key); },
    clear: () => storage.clear(),
}, {
    ownKeys: () => [...storage.keys()],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
});

const { NO_PLACE, getPlaces, savePlace, setAccount } = loadSource('src/common/WatchProgress/index.ts');
const { setPlaces } = loadSource('src/common/WatchProgress/places.ts');
const { createWatchSession } = loadSource('src/routes/Player/watchSession.ts');

const makeLibrary = () => ({
    timeChanged: jest.fn(),
    seek: jest.fn(),
    restore: jest.fn(),
    markAsWatched: jest.fn(),
    goOn: jest.fn(),
    save: jest.fn(),
});

const makeSession = (item, carried, start) => {
    const library = makeLibrary();
    const session = createWatchSession({ titleId: 'title', videoId: 'current', isFilm: false, link: 'link', library, carried, start }, {
        item,
        label: null,
        watched: false,
        runtime: 0,
        outro: null,
        next: null,
    });
    return { library, session };
};

beforeEach(() => {
    storage.clear();
    setAccount(null);
    setPlaces('title', {});
});

describe('the size of the file that played', () => {
    const play = (...sizes) => {
        const { session } = makeSession({ videoId: 'current', time: 0, lastWatched: 0, watched: false });
        sizes.forEach((size, second) => session.tick((second + 1) * 1000, 60 * 60 * 1000, size));
        session.settle();
        return getPlaces('title').current;
    };

    it('stays with the place, for the next time', () => {
        expect(play(null, 700, 700)).toMatchObject({ link: 'link', size: 700 });
        // The player tells it a moment after the picture.
        expect(play(null, null).size).toBe(700);
    });

    it('is never the one of another link', () => {
        savePlace('title', 'current', { ...NO_PLACE, time: 80000, link: 'another link', size: 500, updated: Date.now() });
        expect(play(null, null)).toMatchObject({ link: 'link', size: null });
    });
});

describe('when a place was saved', () => {
    it('is told by the clock of the day, as the other devices and the library tell it', () => {
        const { session } = makeSession({ videoId: 'current', time: 0, lastWatched: 0, watched: false });
        for (let second = 1; second < 90; second++) session.tick(second * 1000, 60 * 60 * 1000, null);
        session.settle();
        const { updated } = getPlaces('title').current;
        expect(Number.isSafeInteger(updated)).toBe(true);
        expect(Math.abs(Date.now() - updated)).toBeLessThan(60 * 1000);
    });
});

describe('a jump back', () => {
    const film = { videoId: 'current', time: 0, lastWatched: Date.now(), watched: false };

    it('is not undone by the time that the player sent before it', () => {
        const { session } = makeSession(film);
        session.tick(2700000, 6000000);
        session.seek(0, 6000000);
        session.tick(2701000, 6000000);
        session.tick(1000, 6000000);
        expect(session.getTime()).toBe(1000);
    });

    it('believes a player that stayed where it was', () => {
        const { session } = makeSession(film);
        session.tick(2700000, 6000000);
        session.seek(0, 6000000);
        const now = performance.now();
        const later = jest.spyOn(performance, 'now').mockReturnValue(now + 4000);
        session.tick(2704000, 6000000);
        later.mockRestore();
        expect(session.getTime()).toBe(2704000);
    });
});

describe('watch session library sync', () => {
    it('starts at the newer account time, including when the account went back', () => {
        savePlace('title', 'current', { ...NO_PLACE, time: 80000, reached: 100000, updated: Date.now() - 120000 });
        const { session } = makeSession({ videoId: 'current', time: 40000, lastWatched: Date.now(), watched: false });
        expect(session.startTime).toBe(40000);
    });

    it('keeps the newer local place and supports details without lastWatched', () => {
        savePlace('title', 'current', { ...NO_PLACE, time: 80000, reached: 100000, updated: Date.now() });
        expect(makeSession({ videoId: 'current', time: 40000, lastWatched: Date.now() - 120000, watched: false }).session.startTime).toBe(80000);
        expect(makeSession({ videoId: 'current', time: 40000, watched: false }).session.startTime).toBe(80000);
    });

    it('does not restore an episode with no local place', () => {
        const { library, session } = makeSession({ videoId: 'other', time: 90000, watched: false });

        session.settle();

        expect(library.restore).not.toHaveBeenCalled();
    });

    it('restores an episode with its local unfinished place', () => {
        savePlace('title', 'other', { ...NO_PLACE, time: 45000, duration: 120000, updated: Date.now() });
        const { library, session } = makeSession({ videoId: 'other', time: 90000, watched: false });

        session.settle();

        expect(library.restore).toHaveBeenCalledWith(45000, 120000);
    });

    it('keeps a later library place when taking over the same video', () => {
        const { library, session } = makeSession({ videoId: 'current', time: 40000, watched: false });
        session.update({ item: { videoId: 'current', time: 90000, watched: false }, label: null, watched: false, runtime: 0, outro: null, next: null });

        session.settle();

        expect(library.timeChanged).not.toHaveBeenCalled();
        expect(library.save).toHaveBeenCalledWith(true);
    });
});

describe('another source of the same episode', () => {
    const other = { videoId: 'other', time: 60000, lastWatched: 1, watched: false };

    it('goes on from the first moments, which are saved nowhere', () => {
        expect(makeSession(other, 20000).session.startTime).toBe(20000);
    });

    it('does not go back to where it was long ago', () => {
        savePlace('title', 'current', { ...NO_PLACE, time: 900000, duration: 1800000, updated: Date.now() });
        expect(makeSession(other, 20000).session.startTime).toBe(900000);
        expect(makeSession(other, 1200000).session.startTime).toBe(900000);
    });
});

describe('the right episode after a source that can be another one', () => {
    const HOUR = 60 * 60 * 1000;
    const PLAYER = '#/player/';
    const OLD = { ...NO_PLACE, time: 1100000, duration: HOUR, link: `${PLAYER}old`, size: 9, updated: 1 };
    const START = { isChecked: true, leaves: { link: OLD.link }, offersPlace: true, note: null };
    const here = { videoId: 'current', time: 0, lastWatched: 0, watched: false };
    const open = (start = {}, { item = here, place = OLD, carried } = {}) => {
        savePlace('title', 'current', place);
        return makeSession(item, carried, { ...START, ...start });
    };
    const watch = (session, from, to) => {
        for (let time = from; time <= to; time += 1000) session.tick(time, HOUR);
    };
    const getPlace = () => getPlaces('title').current;

    it('begins at the first second, and offers the old minute', () => {
        const { session } = open();
        expect(session.startTime).toBe(0);
        expect(session.offeredTime).toBe(1100000);
    });

    it('keeps the old place until somebody watches this one', () => {
        const { library, session } = open();
        watch(session, 0, 20000);
        session.pause();
        expect(getPlace()).toEqual(OLD);
        session.settle();
        expect(getPlace()).toEqual(OLD);
        expect(library.timeChanged).not.toHaveBeenCalled();
        expect(library.seek).not.toHaveBeenCalled();
    });

    it('takes its place after half a minute', () => {
        const { library, session } = open();
        watch(session, 0, 45000);
        session.settle();
        expect(getPlace()).toMatchObject({ link: 'link', time: 45000, checked: true });
        // The library goes back only when it is told so.
        expect(library.seek).toHaveBeenCalled();
    });

    it('takes the library back too when that comes after the video has begun', () => {
        const { library, session } = open({}, { item: null });
        const item = { ...here, time: 1100000 };
        session.update({ item, label: null, watched: false, runtime: 0, outro: null, next: null });
        watch(session, 0, 45000);
        const [time] = library.seek.mock.calls.at(-1);
        expect(time).toBeLessThan(40000);
        library.seek.mockClear();
        const other = open({}, { item: null });
        other.session.update({ item, label: null, watched: false, runtime: 0, outro: null, next: null });
        watch(other.session, 0, 5000);
        other.session.seek(300000, HOUR);
        expect(other.library.seek).toHaveBeenLastCalledWith(300000, HOUR);
    });

    it('does not take the old minute of the library for another device', () => {
        const { session } = open();
        watch(session, 0, 45000);
        // The app went away before the library was saved.
        expect(getPlace().reached).toBeGreaterThanOrEqual(here.time);
    });

    it('goes on from the old minute when the person takes it', () => {
        const { session } = open();
        watch(session, 0, 5000);
        session.seek(session.offeredTime, HOUR);
        session.tick(1101000, HOUR);
        session.settle();
        expect(getPlace()).toMatchObject({ link: 'link', time: 1101000, checked: true });
    });

    it('offers nothing that is worth nothing', () => {
        expect(open({ offersPlace: false }).session.offeredTime).toBe(0);
        expect(open({}, { place: { ...OLD, time: 9000 } }).session.offeredTime).toBe(0);
        // They were at the end of it.
        expect(open({}, { place: { ...OLD, time: HOUR - 1000, credits: HOUR - 60000 } }).session.offeredTime).toBe(0);
    });

    it('goes on as always when the place is not of the source that was left', () => {
        for (const start of [{ leaves: null }, { leaves: { link: `${PLAYER}something else` } }]) {
            const { session } = open(start);
            expect(session.startTime).toBe(1100000);
            expect(session.offeredTime).toBe(0);
        }
    });

    it('begins again also when only the library, or another device, has the minute', () => {
        const item = { ...here, time: 1100000, lastWatched: 5 };
        const synced = open({ leaves: { link: null } }, { item, place: { ...OLD, link: null } });
        expect(synced.session.startTime).toBe(0);
        expect(synced.session.offeredTime).toBe(1100000);
        setPlaces('title', {});
        const { library, session } = makeSession(item, 0, { ...START, leaves: { link: null } });
        expect([session.startTime, session.offeredTime]).toEqual([0, 1100000]);
        watch(session, 0, 20000);
        session.pause();
        expect(getPlace()).toBe(undefined);
        expect(library.timeChanged).not.toHaveBeenCalled();
        // With no minute there is nothing to keep, whatever played there.
        savePlace('title', 'current', { ...OLD, time: 0 });
        const again = makeSession(here, 0, START).session;
        watch(again, 0, 20000);
        again.pause();
        expect(getPlace()).toMatchObject({ time: 20000, link: 'link' });
        setPlaces('title', {});
        const fresh = makeSession(here, 0, { ...START, leaves: { link: null } }).session;
        watch(fresh, 0, 20000);
        fresh.pause();
        expect(getPlace().time).toBe(20000);
    });

    it('does not begin again when this one itself is the saved one', () => {
        savePlace('title', 'current', { ...OLD, link: 'link' });
        expect(makeSession(here, 0, { ...START, leaves: { link: 'link' } }).session.startTime).toBe(1100000);
    });

    it('begins once: the next time it goes on', () => {
        const first = open().session;
        watch(first, 0, 60000);
        first.settle();
        expect(makeSession(here, 0, START).session.startTime).toBe(60000);
    });

    it('does not take the title away from another episode that is not over', () => {
        savePlace('title', 'other', { ...NO_PLACE, time: 45000, duration: 120000, updated: Date.now() });
        const { library, session } = open({}, { item: { videoId: 'other', time: 45000, lastWatched: 1, watched: false } });
        watch(session, 0, 10000);
        session.settle();
        expect(library.restore).toHaveBeenCalledWith(45000, 120000);
        expect(getPlace()).toEqual(OLD);
    });

    it('is done like any other when it is watched to the end', () => {
        const { library, session } = open();
        watch(session, 0, 40000);
        session.seek(HOUR - 2000, HOUR);
        session.tick(HOUR - 1000, HOUR);
        expect(session.goOn(true)).toBe(true);
        expect(library.markAsWatched).toHaveBeenCalled();
        expect(getPlace()).toMatchObject({ time: 0, watched: true });
    });

    it('remembers whether somebody has looked at the source', () => {
        const save = (start, link = 'link') => {
            savePlace('title', 'current', { ...NO_PLACE, time: 60000, duration: HOUR, link, checked: true, updated: 1 });
            const { session } = makeSession(here, 0, start);
            watch(session, 60000, 61000);
            session.settle();
            return getPlace().checked;
        };
        expect(save({ ...START, leaves: null, isChecked: true })).toBe(true);
        expect(save({ ...START, leaves: null, isChecked: false })).toBe(false);
        expect(save(null)).toBe(true);
        // Nobody has looked at this one.
        expect(save(null, `${PLAYER}another`)).toBe(false);
    });
});
