// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');
const renderHooks = require('./renderPlayerHooks');

const Subtitles = loadSource('src/common/Subtitles/index.ts');
const { default: splitBest } = loadSource('src/routes/Player/SubtitlesMenu/splitBest.ts');

const NAME = 'The.Film.2019.1080p.BluRay.x264-SPARKS';
const track = (id, others = {}) => ({ id, addonSubtitleId: id, lang: 'ara', url: `https://a/${id}`, origin: 'Add-on', marks: { movieReleaseName: `The.Film.2019.WEB.x264-${id}` }, ...others });
const order = (tracks, fits) => {
    const { render, close } = renderHooks((load) => {
        const rank = load('useRankedSubtitles');
        return () => rank({ tracks, installed: tracks, film: { names: [`${NAME}.mkv`] }, broken: [], opened: {}, fits, isOpen: false });
    }, { 'stremio/common/Subtitles': Subtitles, 'stremio/common/languages': { toCode: (lang) => lang } });
    const ranked = render();
    close();
    const { best, others } = splitBest(ranked.tracks, ranked.about);
    return { ranked: ranked.tracks.map(({ id }) => id), menu: best.concat(others).map(({ track }) => track.id) };
};

describe('the next subtitle that is offered', () => {
    const source = track('source', { exclusive: true });

    it('is the one that the menu shows next', () => {
        const { ranked, menu } = order([source, track('plain'), track('heard')], { heard: 1 });
        expect(ranked).toEqual(['heard', 'source', 'plain']);
        expect(menu).toEqual(ranked);
    });

    it('is none of a machine before one of the source, whatever its timing is', () => {
        const machine = track('machine', { marks: { movieReleaseName: NAME, aiTranslated: 'true' } });
        const { ranked, menu } = order([source, machine], { machine: 1 });
        expect(ranked).toEqual(['source', 'machine']);
        expect(menu).toEqual(ranked);
    });

    it('is one of the source last when it is for another film', () => {
        const { ranked, menu } = order([source, track('plain')], { source: 0 });
        expect(ranked).toEqual(['plain', 'source']);
        expect(menu).toEqual(ranked);
    });
});
