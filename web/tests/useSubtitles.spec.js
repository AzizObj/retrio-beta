// Copyright (C) 2026 The Noir Authors

/* global afterEach, beforeEach, describe, expect, global, jest, test */

const EventEmitter = require('eventemitter3');
const loadSource = require('./loadSource');
const renderHooks = require('./renderPlayerHooks');

const languages = loadSource('src/common/languages.ts');
const track = (addon, id, name, others = {}) => ({
    id: `https://${addon}/manifest.json_${id}`, addonSubtitleId: id, lang: 'ara', url: `https://${addon}/${id}.srt`, origin: addon,
    label: null, marks: name ? { movieReleaseName: name } : {}, ...others,
});
const other = track('a', '1', 'The.Film.2019.WEB-DL.x264-NTG');
const unknown = track('a', '2', 'The Film');
const same = track('b', '3', 'The.Film.2019.BluRay.x264-SPARKS');
const english = track('b', '4', 'The.Film.2019.BluRay.x264-SPARKS', { lang: 'eng' });

// The lines of a whole film, or of a part of it.
const spoken = (count = 1000, to = 5600) => Array.from({ length: count }, (_, index) => ({ start: 60 + (to - 60) * index / count, end: 62 + (to - 60) * index / count, text: 'وين رحت أمس' }));

const open = ({ streamState = null, texts = {}, filename = 'The.Film.2019.1080p.BluRay.x264-SPARKS.mkv', embedded = [] } = {}) => {
    const events = new EventEmitter();
    const stream = { url: 'https://film', behaviorHints: { filename } };
    const player = { selected: { stream }, subtitles: [], streamState, seriesInfo: null };
    const state = {
        stream: null, loaded: false, buffering: true, paused: false, videoParams: null, time: null, duration: null, audioTracks: [], selectedAudioTrackId: null,
        subtitlesTracks: embedded, selectedSubtitlesTrackId: null, extraSubtitlesTracks: [], selectedExtraSubtitlesTrackId: null, extraSubtitlesPreview: [],
    };
    const nothing = () => jest.fn();
    const video = {
        events, state,
        addExtraSubtitlesTracks: nothing(), addLocalSubtitles: nothing(), setExtraSubtitlesTiming: nothing(), setSubtitlesDelay: nothing(), setSubtitlesSize: nothing(),
        setSubtitlesOffset: nothing(), setSubtitlesTextColor: nothing(), setSubtitlesBackgroundColor: nothing(), setSubtitlesOutlineColor: nothing(), setSubtitlesBold: nothing(),
        setSubtitlesTrack: jest.fn((id) => { state.selectedSubtitlesTrackId = id; }),
        setExtraSubtitlesTrack: jest.fn((id) => { state.selectedExtraSubtitlesTrackId = id; if (id !== null) state.selectedSubtitlesTrackId = null; }),
    };
    let syncArgs = null;
    const synced = { offset: 0 };
    const args = {
        player, video, settings: { subtitlesLanguage: 'ara', secondarySubtitlesLanguage: 'eng', interfaceLanguage: 'eng' }, hasPremium: false, streamStateChanged: nothing(),
        menusOpen: false, routeFocused: true, closeMenus: nothing(), closeSubtitlesMenu: nothing(), toggleSubtitlesMenu: nothing(), openLiveSyncMenu: nothing(),
    };
    const toast = { show: jest.fn() };
    const loadLines = jest.fn(async ({ addonSubtitleId }) => {
        const text = texts[addonSubtitleId] ?? spoken();
        if (typeof text === 'string') throw new Error(text);
        return text;
    });
    const hooks = renderHooks((load) => {
        const use = load('useSubtitles');
        return () => use(args);
    }, {
        'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
        'stremio/common': {
            CONSTANTS: { DEFAULT_SUBTITLES_LANGUAGE: 'eng', SUBTITLES_SIZES: [100], SUPPORTED_LOCAL_SUBTITLES: [] }, languages,
            getKeyboardShortcutKeys: () => [], useFileDropListener: () => {}, useInterval: () => ({ cancel: () => {}, start: () => {} }), useTimeout: () => ({ cancel: () => {}, start: () => {} }),
            useSettings: () => [{}, () => {}], useShortcut: () => {}, useToast: () => toast,
        },
        'stremio/common/SubtitleSync': { readDelay: () => 0, saveDelay: () => {}, shortName: (name) => name, NO_LINES: 'none', loadLines },
        './useSubtitleSync': { __esModule: true, default: (given) => { syncArgs = given; const { offset } = synced; return { menu: null, note: null, counter: null, offsetAt: () => offset }; } },
    });
    const render = () => { hooks.render(); return hooks.render(); };
    const answer = (...tracks) => {
        player.subtitles = player.subtitles.concat(tracks);
        state.extraSubtitlesTracks = state.extraSubtitlesTracks.concat(tracks);
        return render();
    };
    const play = () => { Object.assign(state, { loaded: true, buffering: false, videoParams: { filename }, time: 0, duration: 6000000 }); return render(); };
    // Time goes by, and what was opened meanwhile is read.
    const wait = async (seconds) => {
        jest.advanceTimersByTime(seconds * 1000);
        for (let turn = 0; turn < 40; turn++) {
            await Promise.resolve();
            jest.advanceTimersByTime(0);
            render();
        }
    };
    state.stream = stream;
    render();
    return {
        wait, loadLines, synced, ...hooks, render, answer, play, args, state, video, events, toast, shown: () => state.selectedExtraSubtitlesTrackId, sync: () => syncArgs };
};
beforeEach(() => {
    jest.useFakeTimers({ now: 1000 });
    global.document = new EventTarget();
});
afterEach(() => {
    jest.useRealTimers();
    delete global.document;
});

const ids = (tracks) => tracks.map(({ id }) => id);

describe('the delay that is set by hand', () => {
    test('counts from the timing of now, also with a key or a button that is held since before', () => {
        const player = open();
        player.answer(same);
        player.play();
        const { onExtraSubtitlesDelayChanged: held } = player.render().subtitlesMenuProps;
        held(500);
        expect(player.video.setSubtitlesDelay).toHaveBeenLastCalledWith(500);
        player.synced.offset = 800;
        player.render();
        held(550);
        expect(player.video.setSubtitlesDelay).toHaveBeenLastCalledWith(-250);
    });
});

describe('a subtitle that was moved by hand', () => {
    test('stays when a better one comes', () => {
        const player = open();
        player.answer(other);
        player.play();
        player.render().subtitlesMenuProps.onExtraSubtitlesDelayChanged(300);
        player.answer(same);
        expect(player.shown()).toBe(other.id);
    });
});

describe('the subtitle that comes by itself', () => {
    test('is the best of the language, whatever the add-ons put first', () => {
        const player = open();
        player.answer(other, unknown, english, same);
        expect(player.shown()).toBe(same.id);
    });

    test('is there with the first answer, and gives way to a clearly better one in the first moments', () => {
        const player = open();
        player.answer(other);
        expect(player.shown()).toBe(other.id);
        player.play();
        jest.advanceTimersByTime(4000);
        player.answer(same);
        expect(player.shown()).toBe(same.id);
    });

    test('stays when the better one comes late', () => {
        const player = open();
        player.answer(other);
        player.play();
        jest.advanceTimersByTime(15000);
        const { subtitlesMenuProps } = player.answer(same);
        expect(player.shown()).toBe(other.id);
        // It is still the first in the menu.
        expect(ids(subtitlesMenuProps.extraSubtitlesTracks)).toEqual([same.id, other.id]);
    });

    test('stays when the one that comes is as good', () => {
        const player = open();
        const first = track('z', '9', 'The.Film.2019.720p.BluRay.x264-SPARKS');
        player.answer(first);
        player.answer(same);
        expect(player.shown()).toBe(first.id);
    });

    test('never takes the place of one that was chosen, now or before', () => {
        const now = open();
        const { subtitlesMenuProps } = now.answer(other, unknown);
        subtitlesMenuProps.onExtraSubtitlesTrackSelected(other);
        now.answer(same);
        expect(now.shown()).toBe(other.id);

        const before = open({ streamState: { subtitleTrack: { id: other.id, embedded: false, language: 'ara' }, subtitlesEnabled: true } });
        before.answer(same, other);
        expect(before.shown()).toBe(other.id);
    });

    test('is the next best when it cannot be loaded, and never a tool of an add-on', () => {
        const player = open();
        const tool = track('t', 'translate_eng_to_ara', null);
        player.answer(tool, other, same);
        player.events.emit('error', { code: 70, track: same });
        player.render();
        expect(player.shown()).toBe(other.id);
        player.events.emit('error', { code: 70, track: other });
        player.render();
        expect(player.shown()).not.toBe(tool.id);
    });

    test('is the one inside the film when it has the language', () => {
        const player = open({ embedded: [{ id: 'EMBEDDED_0', lang: 'ara', label: 'Arabic', origin: 'EMBEDDED', embedded: true }] });
        player.answer(same);
        expect(player.state.selectedSubtitlesTrackId).toBe('EMBEDDED_0');
        expect(player.shown()).toBe(null);
    });
});

describe('the list of subtitles', () => {
    test('does not move under the hand of who reads it', () => {
        const player = open();
        player.answer(other, unknown);
        player.args.menusOpen = true;
        player.render();
        expect(ids(player.answer(same).subtitlesMenuProps.extraSubtitlesTracks)).toEqual([unknown.id, other.id, same.id]);
        player.args.menusOpen = false;
        expect(ids(player.render().subtitlesMenuProps.extraSubtitlesTracks)).toEqual([same.id, unknown.id, other.id]);
    });

    test('says the same about each one while somebody reads it, but for bad news', () => {
        const player = open();
        player.answer(other, same);
        player.args.menusOpen = true;
        player.render();
        const says = () => Array.from(player.render().subtitlesMenuProps.subtitlesAbout, ([id, { fit }]) => [id, fit]);
        const before = Object.fromEntries(says());
        player.sync().onFits({ [other.id]: 1 });
        player.render();
        expect(Object.fromEntries(says())).toEqual(before);
        player.sync().onFits({ [same.id]: 0 });
        player.render();
        expect(Object.fromEntries(says())).toEqual({ ...before, [same.id]: 'off' });
        player.args.menusOpen = false;
        expect(Object.fromEntries(says())).toEqual({ [other.id]: 'certain', [same.id]: 'off' });
    });

    test('gives the sync the best ones first, without tools and halves', () => {
        const player = open();
        player.answer(track('t', 'translate_ara', null), track('a', '7', 'The.Film.2019.BluRay.CD1'), other, english, same);
        expect(ids(player.sync().tracks)).toEqual([same.id, other.id, english.id]);
    });
});

describe('the text of the best subtitles', () => {
    const many = (count, addon = 'a') => Array.from({ length: count }, (_, index) => track(addon, `${addon}${index}`, 'The.Film.2019.BluRay.x264-SPARKS', { marks: { fileName: `${addon}${index}`, movieReleaseName: 'The.Film.2019.BluRay.x264-SPARKS' } }));

    it('is looked into only when the film runs, one after the other', async () => {
        const player = open();
        player.answer(same, unknown);
        await player.wait(60);
        expect(player.loadLines).not.toHaveBeenCalled();
        player.play();
        await player.wait(3);
        expect(player.loadLines).not.toHaveBeenCalled();
        player.state.paused = true;
        player.render();
        await player.wait(60);
        expect(player.loadLines).not.toHaveBeenCalled();
        player.state.paused = false;
        player.render();
        await player.wait(7);
        expect(player.loadLines.mock.calls.map(([{ addonSubtitleId }]) => addonSubtitleId)).toEqual(['3', '2']);
    });

    it('takes one with half of the film away, however late, unless somebody chose it', async () => {
        const texts = { 3: spoken(500, 2800) };
        const player = open({ texts });
        player.answer(same, unknown);
        player.play();
        expect(player.shown()).toBe(same.id);
        await player.wait(30);
        expect(player.shown()).toBe(unknown.id);
        expect(ids(player.sync().tracks)).toEqual([unknown.id]);

        const chosen = open({ texts, streamState: { subtitlesEnabled: true, subtitleTrack: { id: same.id, embedded: false, language: 'ara' } } });
        chosen.answer(same, unknown);
        chosen.play();
        await chosen.wait(30);
        expect(chosen.shown()).toBe(same.id);
    });

    it('asks for five good ones, or for eight', async () => {
        const good = open();
        good.answer(...many(12));
        good.play();
        await good.wait(7);
        expect(good.loadLines).toHaveBeenCalledTimes(5);

        const texts = Object.fromEntries(many(12).map(({ addonSubtitleId }) => [addonSubtitleId, 'none']));
        const bad = open({ texts });
        bad.answer(...many(12));
        bad.play();
        await bad.wait(7);
        expect(bad.loadLines).toHaveBeenCalledTimes(8);
    });

    it('leaves a server alone that failed twice, and says nothing about its subtitles', async () => {
        const texts = Object.fromEntries(many(12).map(({ addonSubtitleId }) => [addonSubtitleId, '429']));
        const player = open({ texts });
        player.answer(...many(12), ...many(2, 'b'));
        player.play();
        const shown = player.shown();
        await player.wait(7);
        expect(player.loadLines.mock.calls.filter(([{ origin }]) => origin === 'a')).toHaveLength(2);
        expect(player.loadLines.mock.calls.filter(([{ origin }]) => origin === 'b')).toHaveLength(2);
        expect(player.shown()).toBe(shown);
        // Not even after a pause.
        player.state.paused = true;
        player.render();
        player.state.paused = false;
        player.render();
        await player.wait(7);
        expect(player.loadLines).toHaveBeenCalledTimes(4);
    });
});

describe('a subtitle that is not one for this film', () => {
    const few = track('z', '20', 'The.Film.2019.BluRay.Forced');
    const saved = { subtitlesEnabled: true, subtitleTrack: { id: few.id, embedded: false, language: 'ara' } };

    it('never comes by itself, and does for who chose it', () => {
        const player = open();
        player.answer(few);
        expect(player.shown()).toBeNull();
        player.answer(unknown);
        expect(player.shown()).toBe(unknown.id);

        const chosen = open({ streamState: saved });
        chosen.answer(few, unknown);
        expect(chosen.shown()).toBe(few.id);
    });
});

describe('what the sync finds out', () => {
    it('brings one that has the whole talk above the others, and takes a half one down', () => {
        const player = open();
        player.answer(same, unknown);
        const before = ids(player.sync().tracks);
        expect(before).toEqual([same.id, unknown.id]);
        player.sync().onFits({ [same.id]: 0.5, [unknown.id]: 0.97 });
        player.render();
        expect(ids(player.sync().tracks)).toEqual([unknown.id, same.id]);
        // It was measured with another video.
        player.state.stream = {};
        player.render();
        expect(ids(player.sync().tracks)).toEqual(before);
    });
});

describe('the subtitles inside the film', () => {
    const inside = (number, others = {}) => ({ id: `EMBEDDED_${number}`, lang: 'ara', label: 'Arabic', origin: 'EMBEDDED', embedded: true, ...others });
    const chosen = (player) => player.state.selectedSubtitlesTrackId;

    it('gives the whole one, not the few lines that the film puts first', () => {
        for (const part of [{ forced: true }, { label: 'Arabic (Forced)' }]) {
            const player = open({ embedded: [inside(1, part), inside(2, { hearing: true }), inside(3), inside(4, { preferred: true })] });
            expect(chosen(player)).toBe('EMBEDDED_4');
            expect(ids(player.answer().subtitlesMenuProps.subtitlesTracks)).toEqual(['EMBEDDED_4', 'EMBEDDED_3', 'EMBEDDED_2', 'EMBEDDED_1']);
        }
    });

    it('leaves the few lines for who chooses them, and takes one of an add-on', () => {
        const player = open({ embedded: [inside(1, { forced: true })] });
        expect(chosen(player)).toBeNull();
        player.answer(same);
        expect(player.shown()).toBe(same.id);
        const again = open({ embedded: [inside(1, { forced: true }), inside(2)], streamState: { subtitlesEnabled: true, subtitleTrack: { id: 'EMBEDDED_1', embedded: true, language: 'ara' } } });
        expect(chosen(again)).toBe('EMBEDDED_1');
    });
});
