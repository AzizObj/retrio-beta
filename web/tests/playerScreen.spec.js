// Copyright (C) 2026 The Noir Authors

/* global describe, expect, test, jest */

const loadSource = require('./loadSource');
const renderHooks = require('./renderPlayerHooks');
const { PLAYER_BUTTONS, MOVABLE_BUTTON_IDS, migratePlayerButtons } = loadSource('src/common/CustomInterface/playerButtons.ts');
const { createPlaybackClock } = loadSource('src/routes/Player/playbackClock.ts');

const old = ['pip', 'cast', 'statistics', 'speed', 'upscaler', 'scale', 'subtitles', 'audio'];
const storage = () => {
    const records = new Map();
    return {
        getItem: (key) => records.get(key),
        setItem: (key, value) => records.set(key, value),
        save: (record) => records.set('custom-interface', JSON.stringify(record)),
        load: () => JSON.parse(records.get('custom-interface')),
    };
};

describe('the default player bar', () => {
    test('starts with sound and subtitles and leaves the other tools in More', () => {
        const data = storage();
        migratePlayerButtons(data);
        const { buttonOrder, removedButtons } = data.load();
        expect(buttonOrder.filter((id) => !removedButtons.includes(id))).toEqual(['subtitles', 'audio', 'upscaler']);
        expect(buttonOrder.slice(0, 4)).toEqual(['subtitles', 'audio', 'speed', 'upscaler']);
    });

    test('upgrades the untouched order just once, keeping unrelated settings', () => {
        const data = storage();
        const untouched = { removedButtons: [], buttonOrder: old, layout: 'dock' };
        data.save(untouched);
        migratePlayerButtons(data);
        expect(data.load()).toMatchObject({ layout: 'dock', buttonOrder: MOVABLE_BUTTON_IDS });
        data.save(untouched);
        migratePlayerButtons(data);
        expect(data.load()).toEqual(untouched);
    });

    test.each([
        { buttonOrder: old, removedButtons: ['speed'] },
        { buttonOrder: old.slice().reverse(), removedButtons: [] },
        { buttonOrder: ['speed', 'pip'], removedButtons: ['seek', 'volume'] },
    ])('keeps an existing choice %j', (choice) => {
        const data = storage();
        data.save(choice);
        migratePlayerButtons(data);
        expect(data.load()).toEqual(choice);
    });
});

test('media events keep a stable snapshot until a value changes and release listeners', () => {
    const clock = createPlaybackClock();
    const first = clock.read();
    const listener = jest.fn();
    const unsubscribe = clock.subscribe(listener);
    const tick = jest.fn();
    const stop = clock.subscribeTime(tick);
    clock.update('time', null);
    expect(clock.read()).toBe(first);
    clock.update('time', 0);
    clock.update('buffered', 123);
    clock.update('time', 0);
    expect(clock.read()).toEqual({ time: 0, buffered: 123 });
    expect(first.time).toBe(null);
    unsubscribe();
    stop();
    clock.update('time', null);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(tick).toHaveBeenCalledTimes(1);
    expect(clock.time()).toBe(null);
});

describe('placing tools on the player bar', () => {
    const place = ({ narrow = false, floating = false, order = MOVABLE_BUTTON_IDS, removed = [] } = {}) => {
        const hooks = renderHooks((load) => load('usePlayerTools'), {
            'stremio/common': { useMediaQuery: () => narrow, usePlatform: () => ({ shell: { active: true } }) },
            'stremio/services': { useServices: () => ({ chromecast: { on: jest.fn(), off: jest.fn() } }) },
            'stremio/common/CustomInterface': { PLAYER_BUTTONS, useCustomInterface: () => ({ buttonOrder: order, removedButtons: removed }) },
            'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
        });
        const { inBar, more } = hooks.render({
            videoState: { volume: 80, muted: false, playbackSpeed: 1, videoScale: 'contain', audioTracks: [{}] },
            stream: {}, episodes: 'Episodes', canFullscreen: true, seekable: true, seekStep: 10000,
            previousVideo: null, nextVideo: {}, hasStatistics: true, subtitlesTracks: [{}], shellCastSupported: true,
            pip: { supported: true, active: floating, window: floating ? {} : null }, upscaler: { available: true }, onToggleMenu: {},
        });
        hooks.close();
        return { bar: inBar.map(({ id }) => id), more: more.map(({ id }) => id), previous: inBar.find(({ id }) => id === 'previous') };
    };

    test('keeps a custom order, and what was taken off the bar is not repeated in More', () => {
        const { bar, more, previous } = place({ order: old, removed: ['scale', 'pip', 'seek'] });
        expect(bar).toEqual(['cast', 'statistics', 'speed', 'upscaler', 'subtitles', 'audio', 'volume', 'previous', 'next', 'more', 'fullscreen']);
        expect(previous.disabled).toBe(true);
        expect(more).toEqual([]);
    });

    test('moves the extra tools into More in a narrow window', () => {
        const { bar, more } = place({ narrow: true });
        expect(bar).toEqual(['subtitles', 'volume', 'previous', 'next', 'rewind', 'forward', 'more', 'fullscreen']);
        expect(more).toEqual(['audio', 'speed', 'upscaler', 'scale', 'pip', 'cast', 'statistics']);
    });

    test('keeps the floating tools and the way back in the mini player', () => {
        const { bar, more } = place({ narrow: true, floating: true, removed: ['pip', 'scale', 'next'] });
        expect(bar).toEqual(['scale', 'pip', 'volume', 'previous', 'next', 'more']);
        // The handle at the side has no place there.
        expect(more).toContain('episodes');
    });
});
