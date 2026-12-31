// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, jest, test */

const EventEmitter = require('eventemitter3');
const renderHooks = require('./renderPlayerHooks');

const tracks = [
    { id: 'first', lang: 'eng' },
    { id: 'other-language', lang: 'fra' },
    { id: 'second', lang: 'eng' },
    { id: 'last', lang: 'eng' },
];
const segments = [{ from: 0, offset: 1.2, rate: 1 }];

const open = (automatic = false, { loadCues = async () => [[0, 1, 2]], saved, chosen = true } = {}) => {
    const events = new EventEmitter();
    const saveTiming = jest.fn();
    const shell = {
        active: true,
        capabilities: { subtitleSync: true },
        send: jest.fn(),
        on: events.on.bind(events),
        off: events.off.bind(events),
    };
    const args = {
        ready: true,
        video: {
            state: { stream: {}, time: 5000, duration: 20000, audioTracks: [], videoParams: { hash: 'film', size: 1000 } },
            setExtraSubtitlesTiming: jest.fn(),
        },
        tracks,
        target: tracks[0],
        targetSelected: true,
        manualDelay: 0,
        isChosen: () => chosen,
        isLeft: () => false,
        isSameLanguage: (track, lang) => track.lang === lang,
        onSelect: jest.fn((track) => { args.target = track; }),
        onDelay: jest.fn((delay) => { args.manualDelay = delay; }),
        fits: {},
        onFits: jest.fn(),
        onInside: jest.fn(),
    };
    const hooks = renderHooks((load) => {
        const sync = load('useSubtitleSync');
        return () => sync(args);
    }, {
        'stremio/common': { usePlatform: () => ({ shell }) },
        'stremio/common/PlayerExtras': { useExtra: () => automatic },
        'stremio/common/SubtitleSync': {
            loadCues,
            readDelay: () => 0,
            readTiming: () => saved,
            saveTiming,
            getOffsetAt: (segments) => segments[0].offset,
        },
    });
    hooks.render();
    events.emit('mpv-prop-change', { name: 'path', data: 'file:///C:/film' });
    hooks.render();
    const start = async () => {
        if (!automatic) hooks.render().menu.onClick();
        await Promise.resolve();
        await Promise.resolve();
        return shell.send.mock.calls.at(-1)[1].id;
    };
    return { ...hooks, args, start, saveTiming, result: (id, fields) => events.emit('subtitle-sync-result', { id, ...fields }),
        requests: () => shell.send.mock.calls.filter(([name]) => name === 'subtitle-sync-start').map(([, request]) => request),
        fits: (id, fits, again) => events.emit('subtitle-sync-fits', { id, fits, again }),
        progress: (id, progress, waits, heard = progress) => events.emit('subtitle-sync-progress', { id, progress, heard, waits }) };
};

describe('player sync notes', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    test('a search keeps its highest progress, and the menu stops it', async () => {
        const { start, progress, render, result, close } = open();
        const id = await start();
        progress(id, 0.55);
        progress(id, 0.12);
        expect(render().note).toMatchObject({ state: 'syncing', progress: 55 });
        render().menu.onClick();
        result(id, { answer: { id: 'first', segments } });
        expect(render().note).toBeNull();
        close();
    });

    test('nothing of another file counts any more, and the search begins once more', async () => {
        const { start, progress, fits, result, render, args, saveTiming, close } = open();
        const id = await start();
        progress(id, 0.8);
        result(id, { answer: { id: 'first', segments } });
        expect(render().note).toMatchObject({ state: 'synced' });
        fits(id, {}, true);
        expect(args.onFits).toHaveBeenLastCalledWith({}, true);
        // Null would say that the viewer did not want it.
        expect(saveTiming).toHaveBeenLastCalledWith(expect.anything(), 'first', undefined);
        expect(render().note).toMatchObject({ state: 'syncing', progress: null });
        progress(id, 0.1);
        expect(render().note).toMatchObject({ state: 'syncing', progress: 10 });
        result(id, { strange: true });
        expect(render().note).toMatchObject({ state: 'no-match' });
        close();
    });

    test('nothing of another file comes back with a subtitle that is not on screen now', async () => {
        const { start, fits, result, render, args, requests, saveTiming, close } = open(true);
        result(await start(), { answer: { id: 'first', segments } });
        args.embeddedSelected = true;
        render();
        render();
        // Now only the file itself is read, for nobody.
        const { id, tracks: none } = requests().at(-1);
        expect(none).toEqual([]);
        fits(id - 1, {}, true);
        expect(args.onFits).not.toHaveBeenCalled();
        fits(id, {}, true);
        expect(args.video.setExtraSubtitlesTiming).toHaveBeenLastCalledWith('first', null, undefined, true);
        expect(saveTiming).toHaveBeenLastCalledWith(expect.anything(), 'first', undefined);
        close();
    });

    test('one of another file that seemed to be in time is looked at once more', async () => {
        const { start, fits, result, render, args, requests, saveTiming, close } = open(true);
        result(await start(), { answer: { id: 'first', segments: [] } });
        expect(saveTiming).toHaveBeenLastCalledWith(expect.anything(), 'first', []);
        args.embeddedSelected = true;
        render();
        render();
        fits(requests().at(-1).id, {}, true);
        expect(saveTiming).toHaveBeenLastCalledWith(expect.anything(), 'first', undefined);
        close();
    });

    test('the plate stays while something new is heard, also when the number is at its end', async () => {
        const { start, progress, render, close } = open(true);
        const id = await start();
        for (let heard = 1; heard < 4; heard++) {
            progress(id, 0.95, null, heard);
            render();
            jest.advanceTimersByTime(15000);
            render();
            expect(render().note).toMatchObject({ state: 'syncing', progress: 95 });
        }
        jest.advanceTimersByTime(5100);
        render();
        expect(render().note).toMatchObject({ state: 'later' });
        close();
    });

    test('one that did not fit another sound track can fit this one', async () => {
        const { start, result, render, args, close } = open();
        const id = await start();
        result(id, { strange: true });
        expect(render().note).toMatchObject({ state: 'no-match', remaining: 2 });
        args.target = tracks[2];
        render();
        args.video.state.selectedAudioTrackId = 'EMBEDDED_1';
        render();
        result(await start(), { strange: true });
        const { note } = render();
        expect(note).toMatchObject({ state: 'no-match', next: 'other', remaining: 2 });
        close();
    });

    test('an answer for the one before does not take the place of what the viewer took', async () => {
        const { start, result, render, args, close } = open();
        const id = await start();
        render();
        args.isLeft = () => true;
        render();
        result(id, { others: [{ id: 'second', segments }] });
        expect(args.onSelect).not.toHaveBeenCalled();
        close();
    });

    test('one that fits after all is offered again', async () => {
        const { start, result, render, args, close } = open();
        const id = await start();
        result(id, { strange: false });
        expect(render().note).toMatchObject({ state: 'unsure', remaining: 2 });
        result(id, { answer: { id: 'first', segments } });
        expect(render().note).toMatchObject({ state: 'synced' });
        args.target = tracks[2];
        render();
        const next = await start();
        result(next, { strange: true });
        expect(render().note).toMatchObject({ state: 'no-match', remaining: 2 });
        close();
    });

    test('a switch supplied by the shell wins and Undo selects the original', async () => {
        const { start, result, render, args, close } = open();
        const id = await start();
        result(id, { others: [{ id: 'second', segments }] });
        expect(args.onSelect).toHaveBeenCalledWith(tracks[2]);
        expect(render().note).toMatchObject({ state: 'switched', remaining: 0 });
        render().note.act();
        expect(args.onSelect).toHaveBeenLastCalledWith(tracks[0]);
        expect(render().note).toBeNull();
        close();
    });

    test('the note of a switch stays while the other subtitle loads, and goes when the viewer takes a third one', async () => {
        const { start, result, render, args, close } = open();
        const id = await start();
        args.onSelect.mockImplementation(() => undefined);
        result(id, { others: [{ id: 'second', segments }] });
        render();
        expect(render().note).toMatchObject({ state: 'switched' });
        args.target = tracks[2];
        render();
        expect(render().note).toMatchObject({ state: 'switched' });
        args.target = tracks[0];
        render();
        expect(render().note).toBeNull();
        close();
    });

    test('a mismatch offers only later versions in the same language and ignores stale results', async () => {
        const { start, result, render, args, close } = open();
        const id = await start();
        result(id, {});
        expect(render().note).toMatchObject({ state: 'no-match', next: 'other', remaining: 2 });
        render().note.act();
        expect(args.onSelect).toHaveBeenCalledWith(tracks[2]);
        result(id, { answer: { id: 'first', segments } });
        expect(render().note.state).toBe('preparing');
        await Promise.resolve();
        await Promise.resolve();
        expect(render().note.state).toBe('syncing');
        close();
    });

    test('a mismatch offers none that is known to be for another video, and says when that is true for most of them', async () => {
        const { start, result, render, args, close } = open();
        const id = await start();
        args.fits = { first: 0, second: 0 };
        result(id, { strange: true });
        render().note.act();
        expect(args.onSelect).toHaveBeenLastCalledWith(tracks[3]);
        args.target = tracks[0];
        args.onSelect.mockClear();
        close();

        const player = open();
        const other = await player.start();
        player.args.fits = { 'first': 0, 'second': 0, 'last': 0, 'other-language': 0.3 };
        player.result(other, { strange: true });
        expect(player.render().note).toMatchObject({ state: 'no-match', next: null, remaining: 0, isStrangeVideo: true });
        player.args.fits = { ...player.args.fits, 'other-language': 1 };
        expect(player.render().note.isStrangeVideo).toBe(false);
        player.close();
    });

    test('the one inside the video is offered before any other', async () => {
        const { start, result, render, args, close } = open();
        const id = await start();
        args.inside = { id: 'EMBEDDED_1', lang: 'eng', embedded: true };
        result(id, { strange: true });
        expect(render().note.next).toBe('inside');
        render().note.act();
        expect(args.onInside).toHaveBeenCalledWith(args.inside);
        expect(args.onSelect).not.toHaveBeenCalled();
        close();
    });

    test('what nobody can say is not called a mismatch, and its answer can still come', async () => {
        const { start, result, render, close } = open(true);
        const id = await start();
        result(id, { strange: false });
        expect(render().note).toMatchObject({ state: 'unsure' });
        expect(render().menu.state).toBe('unsure');
        result(id, { answer: { id: 'first', segments } });
        expect(render().note).toMatchObject({ state: 'synced' });
        close();
    });

    test('an automatic run is told like one that somebody asked for, from its start to its end', async () => {
        for (const automatic of [true, false]) {
            const { start, progress, result, render, args, close } = open(automatic);
            const id = await start();
            expect(render().note).toMatchObject({ state: 'syncing', progress: null, wait: null });
            progress(id, 0.43, null);
            expect(render().note).toMatchObject({ state: 'syncing', progress: 43 });
            args.targetSelected = false;
            expect(render().note).toBeNull();
            args.targetSelected = true;
            result(id, { strange: true });
            expect(render().note).toMatchObject({ state: 'no-match' });
            // The search goes on, and what it finds later is told too.
            result(id, { answer: { id: 'first', segments } });
            expect(render().note).toMatchObject({ state: 'synced', offset: 1200 });
            jest.advanceTimersByTime(5000);
            expect(render().note).toBeNull();
            close();
        }
    });

    test('one that matches already is told to who saw the search, and to nobody else', async () => {
        const nothing = [{ from: 0, offset: 0, rate: 1 }];
        const slow = open(true);
        const id = await slow.start();
        jest.advanceTimersByTime(1500);
        slow.result(id, { answer: { id: 'first', segments: nothing } });
        expect(slow.render().note).toMatchObject({ state: 'in-sync' });
        slow.close();
        const fast = open(true);
        fast.result(await fast.start(), { answer: { id: 'first', segments: nothing } });
        expect(fast.render().note).toBeNull();
        fast.close();
        const asked = open();
        asked.result(await asked.start(), { answer: { id: 'first', segments: nothing } });
        expect(asked.render().note).toMatchObject({ state: 'in-sync' });
        asked.close();
    });

    test('a search that waits says for what, then that it goes on by itself, and is there again with the first sound', async () => {
        const player = open(true);
        const id = await player.start();
        player.progress(id, 0, 'sound');
        expect(player.render().note).toMatchObject({ state: 'syncing', progress: null, wait: 'sound' });
        jest.advanceTimersByTime(19900);
        expect(player.render().note).toMatchObject({ state: 'syncing' });
        jest.advanceTimersByTime(200);
        player.render();
        expect(player.render().note).toMatchObject({ state: 'later', wait: 'sound' });
        jest.advanceTimersByTime(5100);
        expect(player.render().note).toBeNull();
        // The shell says it too, a while later. That says nothing about the subtitle.
        player.result(id, { method: 'audio', answer: null, deaf: true });
        expect(player.render().menu.state).toBe('idle');
        expect(player.render().note).toBeNull();
        player.progress(id, 0.2, null);
        player.render();
        expect(player.render().note).toMatchObject({ state: 'syncing', progress: 20, wait: null });
        player.progress(id, 0.2, 'talk');
        expect(player.render().note).toMatchObject({ state: 'syncing', progress: 20, wait: 'talk' });
        jest.advanceTimersByTime(20100);
        player.render();
        expect(player.render().note).toMatchObject({ state: 'later', wait: 'talk' });
        // One that goes on takes the word about it away.
        player.progress(id, 0.3, null);
        player.render();
        expect(player.render().note).toMatchObject({ state: 'syncing', progress: 30 });
        player.result(id, { method: 'audio', answer: { id: 'first', segments } });
        expect(player.render().note).toMatchObject({ state: 'synced', offset: 1200 });
        player.close();
    });

    test('a search that stands still for no known reason does not make one up', async () => {
        const player = open(true);
        const id = await player.start();
        player.progress(id, 0.4, null);
        player.render();
        jest.advanceTimersByTime(20100);
        // The same note goes on, so there is no moment without one.
        expect(player.render().note).not.toBeNull();
        expect(player.render().note).toMatchObject({ state: 'later', wait: null });
        player.close();
    });

    test('nothing that was not read yet goes away under a menu', async () => {
        const player = open();
        const id = await player.start();
        player.args.isCovered = true;
        player.result(id, { answer: { id: 'first', segments } });
        player.render();
        jest.advanceTimersByTime(60000);
        expect(player.render().note).toMatchObject({ state: 'synced' });
        player.args.isCovered = false;
        player.render();
        jest.advanceTimersByTime(4900);
        expect(player.render().note).toMatchObject({ state: 'synced' });
        jest.advanceTimersByTime(200);
        expect(player.render().note).toBeNull();
        player.close();
    });

    test('the next one is offered wherever the wrong one went in the list, and each only once', async () => {
        const player = open();
        const { args } = player;
        // Its place is the last one as soon as the shell knows that it is a wrong one.
        args.fits = { first: 0 };
        const sorted = args.tracks.filter(({ id }) => id !== 'first').concat(tracks[0]);
        const id = await player.start();
        args.tracks = sorted;
        player.result(id, { strange: false });
        expect(player.render().note).toMatchObject({ state: 'unsure', next: 'other', remaining: 2 });
        player.render().note.act();
        player.render();
        for (let turn = 0; turn < 4; ++turn) await Promise.resolve();
        expect(args.target.id).toBe('second');
        args.fits = {};
        player.result(player.requests().at(-1).id, { strange: false });
        expect(player.render().note).toMatchObject({ state: 'unsure', next: 'other', remaining: 1 });
        player.close();
    });

    test('an answer that comes late does not take the place of the one inside the video', async () => {
        const player = open();
        const id = await player.start();
        player.args.inside = { id: 'EMBEDDED_1', lang: 'ara', embedded: true };
        player.result(id, {});
        expect(player.render().note).toMatchObject({ state: 'no-match', next: 'inside' });
        player.render().note.act();
        expect(player.args.onInside).toHaveBeenCalledWith(player.args.inside);
        player.result(id, { others: [{ id: 'second', segments }] });
        expect(player.args.onSelect).not.toHaveBeenCalled();
        expect(player.args.video.setExtraSubtitlesTiming).not.toHaveBeenCalled();
        player.close();
    });

    test('a press on a search that waits shows it again, and nothing that it heard is lost', async () => {
        const player = open(true);
        const id = await player.start();
        player.progress(id, 0.4, 'sound');
        player.render();
        jest.advanceTimersByTime(20100);
        player.render();
        player.render();
        jest.advanceTimersByTime(5100);
        expect(player.render().note).toBeNull();
        const before = player.requests().length;
        player.render().menu.onClick();
        player.render();
        expect(player.render().note).toMatchObject({ state: 'syncing', progress: 40 });
        expect(player.render().menu.state).toBe('syncing');
        expect(player.requests()).toHaveLength(before);
        player.result(id, { answer: { id: 'first', segments } });
        expect(player.render().note).toMatchObject({ state: 'synced' });
        player.close();
    });

    test('a subtitle that takes long to load can still be stopped, and its search gets its whole time', async () => {
        let loaded;
        const player = open(false, { loadCues: () => new Promise((done) => { loaded = done; }) });
        player.render().menu.onClick();
        expect(player.render().note).toMatchObject({ state: 'preparing' });
        jest.advanceTimersByTime(21000);
        expect(player.render().note).toMatchObject({ state: 'preparing' });
        expect(player.render().menu.state).toBe('syncing');
        loaded([[0, 1, 2]]);
        await Promise.resolve();
        await Promise.resolve();
        player.render();
        jest.advanceTimersByTime(19900);
        expect(player.render().note).toMatchObject({ state: 'syncing' });
        player.render().menu.onClick();
        expect(player.render().note).toBeNull();
        expect(player.render().menu.state).toBe('idle');
        player.close();
    });

    test('who did not accept a timing gets no answer from the same place, also after a second press', async () => {
        const player = open(false, { saved: null });
        await player.start();
        expect(player.requests().at(-1).refused).toBe(true);
        // The first press stops it, and the next one begins once more.
        player.render().menu.onClick();
        await player.start();
        expect(player.requests().at(-1).refused).toBe(true);
        player.close();
    });

    test('more subtitles for the same search do not bring back a number that stands still', async () => {
        const player = open(true, { chosen: true });
        await player.start();
        const first = player.requests().at(-1);
        expect(first).toMatchObject({ helped: false });
        player.render();
        // The others are slow to load.
        jest.advanceTimersByTime(20100);
        player.render();
        player.render();
        jest.advanceTimersByTime(5100);
        expect(player.render().note).toBeNull();
        for (let turn = 0; turn < 12; ++turn) await Promise.resolve();
        const last = player.requests().at(-1);
        // An answer to the search before them can be on its way, and it still counts.
        expect(last).toMatchObject({ helped: true, id: first.id });
        expect(player.render().note).toBeNull();
        player.close();
    });

    test('another sound track is counted from the start', async () => {
        const player = open(true);
        player.progress(await player.start(), 0.3);
        player.render();
        jest.advanceTimersByTime(20100);
        player.render();
        expect(player.render().note).toMatchObject({ state: 'later' });
        player.args.video.state.selectedAudioTrackId = 'EMBEDDED_1';
        player.render();
        player.render();
        expect(player.render().note).toMatchObject({ state: 'syncing', progress: null });
        player.progress(player.requests().at(-1).id, 0.1);
        expect(player.render().note).toMatchObject({ state: 'syncing', progress: 10 });
        player.close();
    });

    test('a small correction is shown and kept, without a message', async () => {
        const small = [{ from: 0, offset: 0.08, rate: 1 }];
        const { start, result, render, args, saveTiming, close } = open(true);
        const id = await start();
        result(id, { answer: { id: 'first', segments: small } });
        expect(args.video.setExtraSubtitlesTiming).toHaveBeenLastCalledWith('first', small, 0, true);
        expect(saveTiming).toHaveBeenLastCalledWith(expect.anything(), 'first', small);
        expect(render().note).toBeNull();
        expect(render().menu.state).toBe('in-sync');
        close();
    });

    test('the same answer again does not draw the subtitle again, and one that moves nothing takes the timing away', async () => {
        const { start, result, render, args, saveTiming, close } = open(true);
        const id = await start();
        result(id, { answer: { id: 'first', segments } });
        render();
        const { calls } = args.video.setExtraSubtitlesTiming.mock;
        const before = calls.length;
        result(id, { answer: { id: 'first', segments: segments.map((segment) => ({ ...segment })) } });
        render();
        expect(calls.length).toBe(before);
        result(id, { answer: { id: 'first', segments: [{ from: 0, offset: 0, rate: 1 }] } });
        expect(calls.at(-1)).toEqual(['first', null, 0, true]);
        expect(saveTiming).toHaveBeenLastCalledWith(expect.anything(), 'first', []);
        close();
    });

    test('nothing says that the subtitle inside the film was checked', async () => {
        const { start, render, args, close } = open(true);
        await start();
        expect(render().menu.state).toBe('syncing');
        args.embeddedSelected = true;
        args.targetSelected = false;
        render();
        expect(render().menu).toMatchObject({ state: 'inside', enabled: false });
        expect(render().note).toBeNull();
        close();
    });

    test('a small saved correction comes back as one that already matches', () => {
        const small = [{ from: 0, offset: 0.08, rate: 1 }];
        const { render, args, close } = open(false, { saved: small });
        render();
        expect(args.video.setExtraSubtitlesTiming).toHaveBeenLastCalledWith('first', small, undefined, false);
        expect(render().menu.state).toBe('in-sync');
        close();
    });

    test('an automatic search that broke is tried again, later each time', async () => {
        const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        const loadCues = jest.fn(async () => { throw new Error('The subtitle server answered 503'); });
        const { render, close } = open(true, { loadCues });
        const settle = async () => {
            for (let turn = 0; turn < 12; turn++) {
                await Promise.resolve();
                render();
            }
        };
        await settle();
        const first = loadCues.mock.calls.length;
        jest.advanceTimersByTime(20000);
        await settle();
        const second = loadCues.mock.calls.length;
        expect(second).toBeGreaterThan(first);
        jest.advanceTimersByTime(59000);
        await settle();
        expect(loadCues.mock.calls.length).toBe(second);
        jest.advanceTimersByTime(1000);
        await settle();
        expect(loadCues.mock.calls.length).toBeGreaterThan(second);
        errors.mockRestore();
        close();
    });
});

describe('a timing on screen', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const later = (offset) => ({ answer: { id: 'first', segments: [{ from: 0, offset, rate: 1 }] } });
    const quiet = async (callback) => {
        const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        await callback();
        errors.mockRestore();
    };

    test('goes to the shell with the next search, so it knows what somebody reads', async () => {
        const saved = open(true, { saved: segments });
        await saved.start();
        expect(saved.requests().at(-1)).toMatchObject({ answered: true, shown: segments });
        saved.close();

        const player = open(true);
        const id = await player.start();
        expect(player.requests().at(-1)).toMatchObject({ answered: false, shown: [] });
        player.result(id, { answer: { id: 'first', segments } });
        player.args.video.state.selectedAudioTrackId = 'EMBEDDED_1';
        player.render();
        expect(player.requests().at(-1)).toMatchObject({ answered: true, shown: segments });
        player.close();
    });

    test('is still followed when the viewer moves it by hand, and the lines stay where they were put', async () => {
        const player = open(true);
        const id = await player.start();
        player.result(id, later(1.2));
        player.args.manualDelay = -800;
        player.render();
        player.result(id, later(1.6));
        // The place on screen is 1.2 - 0.8 before and 1.6 - 1.2 after.
        expect(player.args.onDelay).toHaveBeenLastCalledWith(-1200);
        // The lines and the delay move together, so the one on screen stays.
        expect(player.args.video.setExtraSubtitlesTiming).toHaveBeenLastCalledWith('first', later(1.6).answer.segments, -1200, true);
        player.render();
        // The sync finds what the hand did, so nothing of that is left.
        player.result(id, later(0.5));
        expect(player.args.onDelay).toHaveBeenLastCalledWith(0);
        player.render();
        // Without a hand the sync moves the lines.
        player.args.onDelay.mockClear();
        player.result(id, later(2));
        expect(player.args.onDelay).not.toHaveBeenCalled();
        expect(player.args.video.setExtraSubtitlesTiming).toHaveBeenLastCalledWith('first', later(2).answer.segments, 0, true);
        player.close();
    });

    test('keeps the place that the viewer gave it when two answers come at once', async () => {
        const player = open(true);
        const id = await player.start();
        player.result(id, later(1.2));
        player.args.manualDelay = -800;
        player.render();
        player.args.onDelay.mockImplementation(() => undefined);
        player.result(id, later(1.6));
        player.result(id, later(2.2));
        expect(player.args.onDelay.mock.calls).toEqual([[-1200], [-1800]]);
        player.close();
    });

    test('goes back to the one before when two answers come before the page is drawn', async () => {
        const player = open(true);
        const id = await player.start();
        player.result(id, later(1.2));
        player.render();
        player.result(id, later(1.8));
        player.result(id, later(1.2));
        expect(player.args.video.setExtraSubtitlesTiming).toHaveBeenLastCalledWith('first', later(1.2).answer.segments, 0, true);
        player.close();
    });

    test('takes the delay away together with the timing', async () => {
        const player = open(true);
        const id = await player.start();
        player.result(id, later(1.2));
        player.args.manualDelay = -800;
        player.render();
        player.render().menu.onClick();
        expect(player.args.video.setExtraSubtitlesTiming).toHaveBeenLastCalledWith('first', null, 0, true);
        expect(player.args.onDelay).toHaveBeenLastCalledWith(0);
        player.close();
    });

    test('is not looked for while the viewer moves the lines by hand', async () => {
        const player = open(true);
        const id = await player.start();
        player.args.manualDelay = 500;
        player.render();
        player.result(id, later(1.2));
        expect(player.args.video.setExtraSubtitlesTiming).not.toHaveBeenCalled();
        expect(player.args.onDelay).not.toHaveBeenCalled();
        player.close();
    });

    test('still comes after the shell told of trouble, because it goes on by itself', () => quiet(async () => {
        const player = open();
        const id = await player.start();
        player.result(id, { error: 'the player shows another video' });
        expect(player.render().note).toMatchObject({ state: 'syncing', wait: 'sound' });
        player.result(id, later(1.2));
        expect(player.render().note).toMatchObject({ state: 'synced' });
        player.close();
    }));

    test('is looked for again after the search broke, also when one is on screen', () => quiet(async () => {
        const player = open(true);
        const id = await player.start();
        player.result(id, later(1.2));
        player.render();
        const before = player.requests().length;
        player.result(id, { error: 'the sync broke', over: true });
        player.render();
        expect(player.render().menu.state).toBe('synced');
        jest.advanceTimersByTime(20000);
        player.render();
        await Promise.resolve();
        await Promise.resolve();
        expect(player.requests().length).toBeGreaterThan(before);
        player.close();
    }));

    test('is looked for again after the search broke, also when another subtitle was on screen by then', () => quiet(async () => {
        const player = open(true);
        const id = await player.start();
        player.result(id, { error: 'the sync broke', over: true });
        player.render();
        player.args.target = tracks[2];
        player.render();
        jest.advanceTimersByTime(20000);
        player.render();
        const before = player.requests().length;
        player.args.target = tracks[0];
        player.render();
        player.render();
        for (let turn = 0; turn < 10; turn++) await Promise.resolve();
        expect(player.requests().slice(before).some(({ tracks }) => tracks[0]?.id === 'first')).toBe(true);
        player.close();
    }));

    test('is not given up when the answer is about a subtitle that left the list', async () => {
        const player = open(true);
        const id = await player.start();
        player.result(id, { answer: { id: 'gone', segments } });
        expect(player.args.onSelect).not.toHaveBeenCalled();
        expect(player.render().menu.state).toBe('syncing');
        expect(player.requests().at(-1).id).toBeGreaterThan(id);
        player.close();
    });
});

describe('a subtitle that nobody chose, and the inside of the file', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const settle = async () => {
        for (let turn = 0; turn < 30; turn++) {
            await Promise.resolve();
            jest.advanceTimersByTime(0);
        }
    };
    const guess = async () => {
        const player = open(true, { chosen: false });
        await settle();
        return player;
    };

    test('is still compared with the others of its language, and stays when it is as good', async () => {
        const player = await guess();
        const last = player.requests().at(-1);
        expect(last.tracks.map(({ id, canReplace }) => [id, canReplace])).toEqual([['first', false], ['second', true], ['last', true]]);
        player.result(last.id, { method: 'embedded', answer: { id: 'first', segments } });
        expect(player.args.onSelect).not.toHaveBeenCalled();
        player.close();
    });

    test('stays when the viewer moved it by hand', async () => {
        const player = await guess();
        const last = player.requests().at(-1);
        player.result(last.id, { answer: { id: 'first', segments } });
        player.args.manualDelay = 700;
        player.render();
        player.result(last.id, { answer: { id: 'second', segments } });
        expect(player.args.onSelect).not.toHaveBeenCalled();
        player.close();
    });

    test('stays also when the sync has taken over what the hand did', async () => {
        const player = await guess();
        const last = player.requests().at(-1);
        player.result(last.id, { answer: { id: 'first', segments } });
        player.args.manualDelay = 700;
        player.render();
        player.args.manualDelay = 0;
        player.render();
        player.result(last.id, { answer: { id: 'second', segments } });
        expect(player.args.onSelect).not.toHaveBeenCalled();
        player.close();
    });

    test('waits for the others when the answer is there before them', async () => {
        const player = open(true, { chosen: false });
        while (!player.requests().some(({ tracks }) => tracks.length === 1)) await Promise.resolve();
        const { id } = player.requests().at(-1);
        player.result(id, { method: 'embedded', answer: { id: 'first', segments } });
        await settle();
        const last = player.requests().at(-1);
        expect(last).toMatchObject({ answered: true });
        expect(last.tracks).toHaveLength(3);
        player.result(last.id, { method: 'embedded', answer: { id: 'second', segments } });
        expect(player.args.onSelect).toHaveBeenCalledTimes(1);
        player.close();
    });

    test('gives its place once to one with more of the film', async () => {
        const player = await guess();
        const { id } = player.requests().at(-1);
        player.result(id, { method: 'embedded', answer: { id: 'second', segments } });
        expect(player.args.onSelect).toHaveBeenCalledTimes(1);
        expect(player.args.onSelect).toHaveBeenCalledWith(tracks[2]);
        player.result(id, { method: 'embedded', answer: { id: 'last', segments } });
        expect(player.args.onSelect).toHaveBeenCalledTimes(1);
        player.close();
    });

    test('hears how the subtitles fit, but not from an older search', async () => {
        const player = await guess();
        const { id } = player.requests().at(-1);
        player.fits(id - 1, { first: 0 });
        expect(player.args.onFits).not.toHaveBeenCalled();
        player.fits(id, { first: 0.5, second: 1 });
        expect(player.args.onFits).toHaveBeenCalledWith({ first: 0.5, second: 1 }, false);
        player.close();
    });
});
