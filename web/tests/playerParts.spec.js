// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it, beforeEach, afterEach, jest */

const loadSource = require('./loadSource');
const renderHooks = require('./renderPlayerHooks');

const { getClosing, isWorthAJump, partAt, readParts } = loadSource('src/routes/Player/parts.ts');

const MINUTE = 60 * 1000;
const DURATION = 22 * MINUTE;
const part = (kind, from, to, named = true) => ({ kind, from, to, named });
const read = (parts, isEpisode = true) => readParts({ playback: 1, parts }, DURATION, isEpisode);

describe('the parts of a video', () => {
    it('are in milliseconds and in the order of the video', () => {
        expect(read([part('intro', 95.5, 125), part('recap', 0, 95.5)])).toEqual([part('recap', 0, 95500), part('intro', 95500, 125000)]);
    });

    it('are never longer than the video, and never a moment', () => {
        expect(read([part('intro', -1, 30), part('credits', 1290, 1400)])).toEqual([part('intro', 0, 30000), part('credits', 1290000, DURATION)]);
        expect(read([part('intro', 10, 13), part('preview', 1318, 1390), part('credits', 2000, 2100)])).toEqual([]);
    });

    it('never stand on each other', () => {
        expect(read([part('recap', 0, 60), part('intro', 59.4, 90)])).toEqual([part('recap', 0, 60000), part('intro', 60000, 90000)]);
        expect(read([part('recap', 0, 60), part('intro', 10, 50), part('credits', 58, 62)])).toEqual([part('recap', 0, 60000)]);
    });

    it('are only the credits in a film', () => {
        expect(read([part('intro', 0, 60), part('credits', 1200, 1320)], false)).toEqual([part('credits', 1200000, DURATION)]);
    });

    it('are nothing before the video is known', () => {
        expect(readParts(null, DURATION, true)).toEqual([]);
        expect(readParts({ playback: 1, parts: [part('intro', 0, 60)] }, null, true)).toEqual([]);
    });

    it('can be skipped until just before they end', () => {
        const parts = read([part('intro', 60, 90)]);
        expect([59, 60, 86, 88, 90].map((time) => isWorthAJump(partAt(parts, time * 1000), time * 1000))).toEqual([false, true, true, false, false]);
        expect(partAt(parts, null)).toBe(null);
    });
});

describe('the credits that the next episode can start in', () => {
    const closing = (...parts) => getClosing(read(parts), DURATION);

    it('go to the end of the video', () => {
        expect(closing(part('credits', 1260, 1320))).toEqual({ from: 1260000, seconds: 10 });
        expect(closing(part('credits', 1100, 1190), part('credits', 1260, 1320))).toEqual({ from: 1260000, seconds: 10 });
        expect(closing(part('intro', 0, 60), part('credits', 1260, 1318, false))).toEqual({ from: 1260000, seconds: 20 });
    });

    it('can have the pictures of the next episode behind them', () => {
        expect(closing(part('credits', 1200, 1290), part('preview', 1290, 1320))).toEqual({ from: 1200000, seconds: 10 });
    });

    it('have no scene behind them', () => {
        expect(closing(part('credits', 1200, 1260))).toBe(null);
        expect(closing(part('credits', 1200, 1312))).toBe(null);
        expect(closing(part('credits', 1100, 1200), part('preview', 1290, 1320))).toBe(null);
    });

    it('are not there when nobody found them', () => {
        expect(closing(part('intro', 0, 60))).toBe(null);
        expect(getClosing([], null)).toBe(null);
    });
});

describe('what the desktop app answers', () => {
    const open = () => {
        const sent = [];
        const listeners = {};
        const shell = { active: true, capabilities: { introFinder: true }, on: (name, listener) => { listeners[name] = listener; }, off: () => undefined, send: (_name, request) => sent.push(request) };
        const { render } = renderHooks((load) => {
            const useParts = load('useParts');
            return ({ episode, video }) => useParts(episode, video);
        }, { 'stremio/common': { usePlatform: () => ({ shell }) } });
        let props = { episode: { show: 'tt1', videoId: 'tt1:1:1', seriesInfo: { season: 1, episode: 1 } }, video: { stream: { url: 'a' }, duration: DURATION } };
        return {
            sent,
            answer: (playback, parts) => listeners['intro-state']({ playback, parts }),
            render: ({ episode, video } = {}) => {
                props = { episode: { ...props.episode, ...episode }, video: { ...props.video, ...video } };
                return render(props);
            },
        };
    };
    const intro = [part('intro', 60, 90, false)];

    it('comes for the video that is open', () => {
        const player = open();
        expect(player.render()).toEqual([]);
        expect(player.sent).toEqual([{ playback: expect.any(Number), show: 'tt1', season: '1', episode: 'tt1:1:1' }]);
        player.answer(player.sent[0].playback, intro);
        expect(player.render()).toEqual([part('intro', 60000, 90000, false)]);
        expect(player.sent.length).toBe(1);
    });

    it('is gone at once with another source, and a late answer changes nothing', () => {
        const player = open();
        player.render();
        const [{ playback }] = player.sent;
        player.answer(playback, intro);
        expect(player.render().length).toBe(1);
        expect(player.render({ video: { stream: { url: 'b' } } })).toEqual([]);
        expect(player.sent[1].playback).not.toBe(playback);
        player.answer(playback, intro);
        expect(player.render()).toEqual([]);
        player.answer(player.sent[1].playback, intro);
        expect(player.render().length).toBe(1);
    });

    it('is asked without a season for a film, and only when the video is there', () => {
        const player = open();
        player.render({ episode: { seriesInfo: null }, video: { duration: null } });
        expect(player.sent).toEqual([]);
        player.render({ video: { duration: DURATION } });
        expect(player.sent[0].season).toBe('');
    });
});

describe('the button that skips a part', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const open = () => {
        let props = { kind: null, controlsShown: false };
        let result = null;
        const { render } = renderHooks((load) => {
            const useSkipPart = load('useSkipPart');
            return () => result = useSkipPart(props.kind, props.controlsShown, props.covered);
        });
        const update = (next = {}) => {
            props = { ...props, ...next };
            render();
            render();
            return { shown: result.shown, offered: result.offered };
        };
        return { update, close: () => { result.close(); return update(); } };
    };

    it('stands alone for ten seconds, and then comes with the controls', () => {
        const { update } = open();
        expect(update({ kind: 'intro' })).toEqual({ shown: true, offered: true });
        jest.advanceTimersByTime(10 * 1000);
        expect(update()).toEqual({ shown: false, offered: false });
        expect(update({ controlsShown: true })).toEqual({ shown: true, offered: false });
        expect(update({ controlsShown: false })).toEqual({ shown: false, offered: false });
    });

    it('stays away when it was closed, until the next part', () => {
        const { update, close } = open();
        update({ kind: 'recap' });
        expect(close()).toEqual({ shown: false, offered: false });
        expect(update({ controlsShown: true })).toEqual({ shown: false, offered: false });
        expect(update({ kind: 'intro' })).toEqual({ shown: true, offered: true });
    });

    it('waits while something covers it, and stays closed behind it', () => {
        const { update, close } = open();
        expect(update({ kind: 'intro', covered: true })).toEqual({ shown: false, offered: false });
        jest.advanceTimersByTime(20 * 1000);
        expect(update({ covered: false })).toEqual({ shown: true, offered: true });
        close();
        update({ covered: true });
        expect(update({ covered: false, controlsShown: true })).toEqual({ shown: false, offered: false });
    });

    it('comes again for somebody who goes back to the part', () => {
        const { update, close } = open();
        update({ kind: 'intro' });
        close();
        update({ kind: null });
        expect(update({ kind: 'intro' })).toEqual({ shown: true, offered: true });
    });
});
