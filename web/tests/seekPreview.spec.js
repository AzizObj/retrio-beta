// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, jest, test */

const EventEmitter = require('eventemitter3');
const loadSource = require('./loadSource');

const { keepPictures, keptPictures, keyOf, nextAhead, nextSweep } = loadSource('src/routes/Player/seekPreviewPictures.ts');
const { default: partOf } = loadSource('src/routes/Player/ControlBar/SeekBar/partOf.ts');

const PICTURE = 'data:image/jpeg;base64,AAAA';

const renderHooks = require('./renderPlayerHooks');

const createShell = () => {
    const events = new EventEmitter();
    return {
        active: true,
        capabilities: { seekPreview: true },
        on: events.on.bind(events),
        off: events.off.bind(events),
        emit: events.emit.bind(events),
        send: jest.fn(),
    };
};

describe('seek bar pictures', () => {
    test('asks for the next two steps ahead of the mouse that have no picture', () => {
        const known = new Map([[11, PICTURE], [12, null]]);
        expect(nextAhead(10, 1, 200, new Map())).toBe(11);
        // A picture that failed is not asked for again.
        expect(nextAhead(10, 1, 200, known)).toBe(null);
        expect(nextAhead(10, -1, 200, known)).toBe(9);
        expect(nextAhead(11, 1, 200, known)).toBe(13);
    });

    test('asks for nothing past the ends of the video', () => {
        expect(nextAhead(200, 1, 200, new Map())).toBe(null);
        expect(nextAhead(0, -1, 200, new Map())).toBe(null);
        expect(nextAhead(199, 1, 200, new Map([[200, PICTURE]]))).toBe(null);
    });

    test('fills the bar from far to near, and stops after every fourth step', () => {
        expect(nextSweep(40, new Map())).toBe(0);
        const known = new Map([[0, PICTURE], [16, PICTURE], [32, null]]);
        // A picture that failed is not asked for again either.
        expect(nextSweep(40, known)).toBe(8);
        [8, 24, 40].forEach((index) => known.set(index, PICTURE));
        expect(nextSweep(40, known)).toBe(4);
        [4, 12, 20, 28, 36].forEach((index) => known.set(index, PICTURE));
        expect(nextSweep(40, known)).toBe(null);
        expect(nextSweep(0, new Map([[0, PICTURE]]))).toBe(null);
    });

    test('keeps the pictures of a video that has an address, without the failures', () => {
        const key = keyOf({ url: 'https://example.com/a.mkv' }, 13.5);
        expect(key).toBe('13.5|https://example.com/a.mkv');
        expect(keyOf({ infoHash: 'abc' }, 5)).toBe(null);
        expect(keyOf(null, 5)).toBe(null);

        keepPictures(key, new Map([[1, PICTURE], [2, null]]));
        expect(Array.from(keptPictures(key))).toEqual([[1, PICTURE]]);
        // A copy: what the player adds does not change what is kept.
        keptPictures(key).set(3, PICTURE);
        expect(keptPictures(key).has(3)).toBe(false);
        expect(keptPictures(null).size).toBe(0);
    });

    test('keeps only the last three videos', () => {
        const keys = ['a', 'b', 'c', 'd'].map((name) => keyOf({ url: `https://example.com/${name}.mkv` }, 5));
        keys.forEach((key) => keepPictures(key, new Map([[1, PICTURE]])));
        expect(keptPictures(keys[0]).size).toBe(0);
        expect(keys.slice(1).map((key) => keptPictures(key).size)).toEqual([1, 1, 1]);
    });

    test('names the intro and the credits under the mouse', () => {
        const parts = [{ kind: 'recap', from: 0, to: 60000 }, { kind: 'intro', from: 60000, to: 90000 }, { kind: 'credits', from: 2400000, to: 2500000 }];
        expect(partOf(59999, parts)).toBe('PLAYER_PART_RECAP');
        expect(partOf(60000, parts)).toBe('PLAYER_PART_INTRO');
        expect(partOf(90000, parts)).toBe(null);
        expect(partOf(2400000, parts)).toBe('PLAYER_PART_CREDITS');
        // A scene behind the credits belongs to the story again.
        expect(partOf(2500000, parts)).toBe(null);
        expect(partOf(100, [])).toBe(null);
        expect(partOf(100, undefined)).toBe(null);
    });
});

describe('loading while the shell seeks', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const open = (isTorrent = false) => {
        const shell = createShell();
        const session = {};
        const clock = loadSource('src/routes/Player/playbackClock.ts').createPlaybackClock();
        clock.update('time', 1000);
        const state = { manifest: { name: 'ShellVideoWithHTMLSubtitlesWithStreamingServer' }, loaded: true, buffering: false };
        const { render, close } = renderHooks((load) => {
            const useSeekLoading = load('useSeekLoading');
            const useSilentSource = load('useSilentSource');
            return () => {
                const loading = useSeekLoading(shell, state);
                const { isQuiet: quiet, isSilent: silent } = useSilentSource({ session, attempt: 0, isWaiting: loading.videoLoading, isTorrent, clock, downloaded: null });
                return { ...loading, quiet, silent };
            };
        });
        render();
        const prop = (name, data) => {
            shell.emit('mpv-prop-change', { name, data });
            return render();
        };
        const advance = (ms) => {
            jest.advanceTimersByTime(ms);
            return render();
        };
        return { state, prop, advance, render, close };
    };

    test('a short seek never waits even if the combined buffering flag turns on', () => {
        const { state, prop, advance, close } = open();
        state.buffering = true;
        expect(prop('seeking', true)).toMatchObject({ seeking: true, videoLoading: false, silent: false });
        expect(advance(599).videoLoading).toBe(false);
        state.buffering = false;
        expect(prop('seeking', false)).toMatchObject({ seeking: false, videoLoading: false, lastSeekEnd: 599 });
        expect(advance(30000)).toMatchObject({ videoLoading: false, silent: false });
        close();
    });

    test('clock movement postpones and clears the ring during a seek', () => {
        const { prop, advance, close } = open();
        prop('time-pos', 1);
        prop('seeking', true);
        advance(500);
        prop('time-pos', 1.1);
        expect(advance(500).videoLoading).toBe(false);
        prop('time-pos', 1.1);
        expect(advance(100).videoLoading).toBe(true);
        expect(prop('time-pos', 1.2).videoLoading).toBe(false);
        expect(advance(600).videoLoading).toBe(true);
        expect(prop('seeking', false).videoLoading).toBe(false);
        close();
    });

    test.each([[false, 15000], [true, 30000]])('a seek without progress gives the source its usual patience (torrent: %s)', (isTorrent, patience) => {
        const { prop, advance, render, close } = open(isTorrent);
        prop('seeking', true);
        prop('paused-for-cache', false);
        expect(advance(600)).toMatchObject({ videoLoading: true, quiet: false, silent: false });
        expect(advance(7999).quiet).toBe(false);
        expect(advance(1)).toMatchObject({ quiet: true, silent: false });
        expect(advance(patience - 8001)).toMatchObject({ quiet: true, silent: false });
        expect(advance(1).silent).toBe(true);
        prop('seeking', false);
        expect(render()).toMatchObject({ videoLoading: false, silent: false });
        close();
    });

    test('another video forgets a jump that the player never ended', () => {
        const { state, prop, advance, render, close } = open();
        prop('paused-for-cache', true);
        prop('seeking', true);
        expect(advance(600)).toMatchObject({ seeking: true, videoLoading: true });
        state.stream = { url: 'https://example.com/next.mkv' };
        render();
        expect(render()).toMatchObject({ seeking: false, videoLoading: false, lastSeekEnd: -Infinity });
        // The same video, opened again after it failed.
        prop('seeking', true);
        advance(600);
        state.loaded = false;
        render();
        state.loaded = true;
        expect(render()).toMatchObject({ seeking: false, videoLoading: false });
        expect(advance(30000).silent).toBe(false);
        close();
    });

    test('a jump keeps the ring of a video that waits for the network', () => {
        const { prop, advance, close } = open();
        expect(prop('paused-for-cache', true).videoLoading).toBe(true);
        expect(prop('seeking', true).videoLoading).toBe(true);
        expect(advance(300).videoLoading).toBe(true);
        expect(prop('paused-for-cache', false).videoLoading).toBe(false);
        expect(advance(300).videoLoading).toBe(true);
        close();
    });

    test('cache buffering still shows the ring outside a seek', () => {
        const { prop, close } = open();
        expect(prop('paused-for-cache', true).videoLoading).toBe(true);
        prop('seeking', true);
        expect(prop('seeking', false).videoLoading).toBe(true);
        expect(prop('paused-for-cache', false).videoLoading).toBe(false);
        close();
    });
});

describe('requesting pictures ahead of the mouse', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const open = (loaded = true) => {
        const shell = createShell();
        const playback = { loaded, blocked: false, lastSeekEnd: -Infinity };
        const video = { stream: { url: 'https://example.com/film.mkv' }, duration: 1000000 };
        const page = renderHooks((load) => {
            const useSeekPreview = load('useSeekPreview');
            return () => useSeekPreview(video.stream, video.duration, video.seekable !== false, playback);
        }, {
            'stremio/common': { usePlatform: () => ({ shell }) },
            'stremio/common/PlayerExtras': { useExtra: () => true },
        });
        const advance = (ms) => {
            jest.advanceTimersByTime(ms);
            page.render();
        };
        const answer = (image = PICTURE) => {
            const [, request] = shell.send.mock.lastCall;
            shell.emit('seek-preview', { ...request, image });
            page.render();
        };
        const requests = (ahead = true) => shell.send.mock.calls.map(([, request]) => request).filter((request) => request.ahead === ahead);
        page.render();
        return { ...page, video, playback, requests, advance, answer };
    };

    test('waits 20 seconds from opening and spaces the pictures of the bar twelve seconds apart', () => {
        const { advance, answer, render, requests, playback, video, close } = open(false);
        advance(25000);
        expect(requests()).toHaveLength(0);
        playback.loaded = true;
        render();
        advance(10000);
        video.duration += 5000;
        render();
        advance(9999);
        expect(requests()).toHaveLength(0);
        advance(1);
        expect(requests()).toHaveLength(1);
        answer();
        render().ask(null);
        advance(11999);
        expect(requests()).toHaveLength(1);
        advance(1);
        expect(requests()).toHaveLength(2);
        close();
    });

    test('the pictures around the mouse come four seconds apart, also when the mouse comes in between', () => {
        const { advance, answer, render, requests, close } = open();
        advance(20000);
        answer();
        advance(1000);
        // This place has its picture already.
        render().ask(0);
        advance(2999);
        expect(requests()).toHaveLength(1);
        advance(1);
        expect(requests()).toHaveLength(2);
        close();
    });

    test('cancels a scheduled request during buffering and waits another 20 seconds after a seek ends', () => {
        const { playback, advance, answer, render, requests, close } = open();
        advance(20000);
        answer();
        playback.blocked = true;
        render();
        advance(25000);
        expect(requests()).toHaveLength(1);
        playback.blocked = false;
        playback.lastSeekEnd = performance.now();
        render();
        advance(19999);
        expect(requests()).toHaveLength(1);
        advance(1);
        expect(requests()).toHaveLength(2);
        close();
    });

    test('a picture ahead that fails rests longer each time and never switches the pictures off', () => {
        const { advance, answer, render, requests, close } = open();
        advance(20000);
        expect(requests()).toHaveLength(1);
        [20000, 40000, 80000].forEach((rest, failed) => {
            answer(null);
            advance(rest - 1);
            expect(requests()).toHaveLength(failed + 1);
            advance(1);
            expect(requests()).toHaveLength(failed + 2);
        });
        expect(render().available).toBe(true);
        // One that works brings the usual pace back.
        answer();
        advance(11999);
        expect(requests()).toHaveLength(4);
        advance(1);
        expect(requests()).toHaveLength(5);
        close();
    });

    test('three pictures under the mouse that fail in a row give the source a minute of rest, and one more try', () => {
        const { render, advance, answer, requests, close } = open();
        const fail = (time) => {
            render().ask(time);
            advance(90);
            answer(null);
        };
        [15000, 25000, 35000].forEach(fail);
        expect(render().available).toBe(false);
        advance(59999);
        expect(render().available).toBe(false);
        advance(1);
        expect(render().available).toBe(true);
        fail(45000);
        expect(render().available).toBe(false);
        advance(60000);
        render().ask(55000);
        advance(90);
        answer();
        expect(render().pictureAt(55000)).toBe(PICTURE);
        // One that works makes the source as good as any other.
        fail(65000);
        expect(render().available).toBe(true);
        expect(requests(false)).toHaveLength(6);
        close();
    });

    test('a picture on its way says so, and one that failed is tried again when the mouse comes back', () => {
        const { render, advance, answer, requests, close } = open();
        const at = (time) => ({ picture: render().pictureAt(time), loading: render().loadingAt(time) });
        render().ask(50000);
        advance(90);
        expect(at(50000)).toEqual({ picture: undefined, loading: true });
        answer(null);
        expect(at(50000)).toEqual({ picture: null, loading: false });
        render().ask(100000);
        render().ask(50000);
        advance(90);
        expect(at(50000)).toEqual({ picture: undefined, loading: true });
        answer();
        expect(at(50000)).toEqual({ picture: PICTURE, loading: false });
        // The place beside it has a picture that is close enough until its own is there.
        expect(at(55000)).toEqual({ picture: PICTURE, loading: true });
        expect(requests(false)).toHaveLength(2);
        close();
    });

    test('the mouse gets at once a picture that was asked for ahead and still waits for the video', () => {
        const { advance, render, requests, close } = open();
        advance(20000);
        const [ahead] = requests();
        render().ask(ahead.time * 1000);
        advance(90);
        expect(requests(false)).toEqual([{ ...ahead, ahead: false }]);
        // Now it is on its way for the mouse, so it is not asked for once more.
        render().ask(ahead.time * 1000 + 1);
        advance(90);
        expect(requests(false)).toHaveLength(1);
        close();
    });

    test('pictures that were off for a moment forget the one that was on its way', () => {
        const { video, advance, render, requests, close } = open();
        advance(20000);
        expect(requests()).toHaveLength(1);
        video.seekable = false;
        render();
        video.seekable = true;
        render();
        advance(12000);
        expect(requests()).toHaveLength(2);
        close();
    });

    test('still asks for pictures under the mouse during the opening wait, buffering and the wait after seeking', () => {
        const { playback, render, advance, answer, requests, close } = open();
        const hover = (time, count) => {
            render().ask(time);
            advance(89);
            expect(requests(false)).toHaveLength(count - 1);
            advance(1);
            expect(requests(false)).toHaveLength(count);
            answer();
        };
        hover(15000, 1);
        playback.blocked = true;
        hover(25000, 2);
        playback.blocked = false;
        playback.lastSeekEnd = performance.now();
        hover(35000, 3);
        expect(requests()).toHaveLength(0);
        close();
    });
});
