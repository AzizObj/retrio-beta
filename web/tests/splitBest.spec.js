// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

const { default: splitBest } = loadSource('src/routes/Player/SubtitlesMenu/splitBest.ts');
const { rankSubtitles } = loadSource('src/common/Subtitles/index.ts');

const track = (id, name, others = {}) => ({ id, addonSubtitleId: id, lang: 'ara', url: `https://a/${id}`, origin: 'Add-on', marks: name ? { movieReleaseName: name } : {}, ...others });
const inside = (id, others = {}) => ({ id, lang: 'ara', label: 'Arabic', origin: 'EMBEDDED', embedded: true, ...others });
const rank = (tracks, checked = {}) => {
    const ranked = rankSubtitles(tracks, { film: { names: ['The.Film.2019.1080p.BluRay.x264-SPARKS.mkv'] }, installed: tracks.map(({ id }) => id), checked });
    return { tracks: ranked.map(({ track }) => track), about: new Map(ranked.map((one) => [one.track.id, one])) };
};
const ids = (list) => list.map(({ track }) => track.id);

describe('the five best subtitles of a language', () => {
    const many = Array.from({ length: 8 }, (_, index) => track(`n${index}`, index === 6 ? 'The.Film.2019.1080p.BluRay.x264-SPARKS' : `The.Film.2019.BluRay.x264-G${index}`));

    it('are the first ones that nothing speaks against, and all of them say the same thing about themselves', () => {
        const { tracks, about } = rank(many, { n0: { isBroken: true } });
        const { best, others } = splitBest(tracks, about);
        expect(ids(best)).toEqual(['n6', 'n1', 'n2', 'n3', 'n4']);
        expect(best.map(({ title }) => title)).toEqual(Array(5).fill('FILM_SUB_LIKELY'));
        expect(others.find(({ track }) => track.id === 'n0').title).toBe('FILM_SUB_UNFIT');
        expect(ids(others).sort()).toEqual(['n0', 'n5', 'n7']);
    });

    it('never stand above a surer one, in the list below them too', () => {
        const names = many.map(({ id }) => id).concat('x1', 'x2');
        const { tracks, about } = rank([...many, track('x1', null), track('x2', 'The.Film.2019.1080p.BluRay.x264-SPARKS')], { n4: { timing: 1 }, n2: { timing: 0.2 } });
        const { best, others } = splitBest(tracks, about);
        const order = ['FILM_SUB_IN_TIME', 'FILM_SUB_LIKELY', null, 'FILM_SUB_OFF', 'FILM_SUB_UNFIT'];
        const steps = [...best, ...others].map(({ title }) => order.indexOf(title));
        expect(best[0].track.id).toBe('n4');
        expect(steps).toEqual(steps.slice().sort((a, b) => a - b));
        expect(steps).toHaveLength(names.length);
    });

    it('are fewer when there are no five good ones', () => {
        const { tracks, about } = rank([track('a', 'The.Film.2019.BluRay.x264-A'), track('b', 'The.Film.2019.BluRay.forced')]);
        const { best, others } = splitBest(tracks, about);
        expect([ids(best), ids(others)]).toEqual([['a'], ['b']]);
        expect(others[0].title).toBe('FILM_SUB_PART');
    });

    it('start with the file of the viewer and the ones inside the film, without the few lines', () => {
        const { tracks, about } = rank(many);
        const own = track('own', null, { origin: 'LOCAL', local: true, label: 'my film.srt' });
        const { best, others } = splitBest([inside('e1'), inside('e2', { forced: true }), ...tracks, own], about);
        expect(ids(best).slice(0, 3)).toEqual(['own', 'e1', 'n6']);
        expect(best.slice(0, 2).map(({ title, isInside }) => [title, isInside])).toEqual([['FILM_SUB_OWN', false], ['FILM_SUB_IN_TIME', true]]);
        expect(ids(others)[0]).toBe('e2');
    });

    it('believe what was heard more than where one comes from', () => {
        const { tracks, about } = rank(many, { n3: { timing: 1 } });
        const own = track('source', null, { exclusive: true });
        const first = splitBest([own, ...tracks], about);
        expect(ids(first.best).slice(0, 3)).toEqual(['n3', 'source', 'n6']);
        expect(first.best.slice(0, 2).map(({ title }) => title)).toEqual(['FILM_SUB_IN_TIME', 'FILM_SUB_LIKELY']);
        const heard = (timing) => new Map([...about, ...rank([own], { source: { timing } }).about]);
        expect(ids(splitBest([own, ...tracks], heard(1)).best)[0]).toBe('source');
        const wrong = splitBest([...tracks, own], heard(0));
        expect(ids(wrong.best)).not.toContain('source');
        expect(wrong.others.at(-1)).toMatchObject({ track: { id: 'source' }, title: 'FILM_SUB_OFF' });
    });

    it('stay where they are while somebody looks at them', () => {
        const first = rank(many.slice(0, 3));
        const kept = ids(splitBest(first.tracks, first.about).best);
        const next = rank(many, { n1: { isBroken: true } });
        const { best } = splitBest(next.tracks, next.about, kept);
        expect(ids(best)).toEqual([...kept, 'n6', 'n3']);
    });

    it('say nothing about their timing when nobody knows it, and are told apart by their release', () => {
        const names = ['Charade.1963.CRiTERiON.720p.BluRay.x264-CiNEFiLE', 'Charade (1963) DVDRip (SiRiUs sHaRe)', 'Charade (1963)'];
        const { best } = splitBest(names.map((name, index) => track(`c${index}`, name)), new Map());
        expect(best.map(({ title, release }) => [title, release])).toEqual([
            [null, 'CRiTERiON 720p BluRay x264-CiNEFiLE'], [null, 'DVDRip (SiRiUs sHaRe)'], [null, null],
        ]);
        expect(best[0].name).toBe(names[0]);
    });

    it('are none that is not in time while there is another one, also a copy', () => {
        const name = 'The.Film.2019.1080p.BluRay.x264-SPARKS';
        const { tracks, about } = rank([track('one', name), track('copy', name), track('off', 'The.Film.2019.720p.WEB-DL.x264-NTb')], { one: { timing: 1 }, copy: { timing: 1 }, off: { timing: 0 } });
        const { best, others } = splitBest(tracks, about);
        expect(ids(best)).toEqual(['one']);
        expect(ids(others)).toEqual(['copy', 'off']);
        const alone = rank([track('off', name)], { off: { timing: 0 } });
        expect(ids(splitBest(alone.tracks, alone.about).best)).toEqual(['off']);
    });

    it('say first that a machine translated them, whatever their timing is', () => {
        const { tracks, about } = rank([track('m', 'The.Film.2019.1080p.BluRay.x264-SPARKS', { marks: { movieReleaseName: 'The.Film.2019.1080p.BluRay.x264-SPARKS', aiTranslated: 'true' } })]);
        expect(splitBest(tracks, about).best[0].title).toBe('FILM_SUB_MACHINE');
    });

    it('likely come with the talk when the source of the video brought them', () => {
        expect(splitBest([track('s', null, { exclusive: true })], new Map()).best[0].title).toBe('FILM_SUB_LIKELY');
    });

    it('never show an address', () => {
        const { best } = splitBest([track('x', null, { label: 'https://a/file.srt?key=secret' })], new Map());
        expect(best[0].name).toBeNull();
    });
});
