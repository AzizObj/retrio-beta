// Copyright (C) 2026 The Noir Authors

/* global describe, it, test, expect */

const loadSource = require('./loadSource');
const { nameRelease, rankSubtitles, readSubtitle } = loadSource('src/common/Subtitles/index.ts');

const FILM = 'The.Film.2019.1080p.BluRay.x264-SPARKS.mkv';
let last = 0;
const subtitle = (addon, id, others = {}) => ({
    id: `https://${addon}/manifest.json_${id}`, addonSubtitleId: id, lang: 'ara', url: `https://${addon}/${id}.srt`, ...others,
});
const official = (name, marks = {}) => subtitle('opensubtitles', String(++last), { marks: { subtitleFileName: `${name}.srt`, movieReleaseName: name, m: 'i', ...marks } });
const labelled = (addon, label, others = {}) => subtitle(addon, String(++last), { label, ...others });
const rank = (tracks, options = {}) => rankSubtitles(tracks, { film: { names: [FILM] }, installed: tracks.map(({ id }) => id), ...options });
const order = (tracks, options) => rank(tracks, options).map(({ track }) => tracks.indexOf(track));

describe('reading a subtitle', () => {
    test('reads the release from the marks of the official add-on', () => {
        expect(readSubtitle(official('The.Film.2019.720p.BluRay.x264-ADHD', { releaseGroup: 'ADHD', fpsMilli: '23976', g: '7' }))).toMatchObject({
            title: 'The.Film.2019.720p.BluRay.x264-ADHD', group: 'adhd', family: 'disc', fps: 23.976, timingGroup: '7', byContent: false, machine: false, tool: false,
        });
    });

    test('reads it from a label, a title and an id', () => {
        expect(readSubtitle(labelled('a', 'SubDL · [SRT] · The.Film.2019.WEB-DL.NF-GRP · HI'))).toMatchObject({ family: 'web', service: 'nf', hearing: true });
        expect(readSubtitle(subtitle('b', '1', { marks: { title: '[100%] [SubDL] The.Film.2019.WEBRip.x264-ION10' } }))).toMatchObject({ family: 'web', group: 'ion10' });
        expect(readSubtitle(subtitle('c', 'v3+|1234|The.Film.2019.BluRay.x264-SPARKS'))).toMatchObject({ family: 'disc', group: 'sparks' });
    });

    test.each([
        ['The.Film.2019.BluRay.Subs.EN-HI', {}, true], ['The.Film.2019.SDH', {}, true], ['The Film (hearing impaired)', {}, true], ['The.Film.2019', { hi: 'true' }, true],
        ['The.Film.2019.non-HI', {}, false], ['Hi.Mom.1970.BluRay', {}, false], ['The.Hi.Lo.Country.1998.1080p', {}, false], ['The.Film.2019', { hi: 'false' }, false],
    ])('knows who %s is for', (name, marks, hearing) => expect(readSubtitle(official(name, marks)).hearing).toBe(hearing));

    test.each([
        ['The Film (AI)', true], ['The Film machine translated', true], ['ترجمة آلية', true], ['ترجمة جوجل', true], ['The Film [Gemini]', true], ['Gemini.Man.2019.1080p.BluRay', false],
        ['A.I.Artificial.Intelligence.2001.BluRay', false], ['Ai.Weiwei.Never.Sorry.2012', false], ['The.Film.2019.BluRay', false],
    ])('knows whether a machine made %s', (name, machine) => expect(readSubtitle(labelled('a', name)).machine).toBe(machine));

    test.each([
        ['The.Film.2019.forced', 'forced'], ['The Film (Foreign parts only)', 'forced'], ['The.Film.2019.DVDRip.CD1', 'half'], ['The Film 1of2', 'half'],
    ])('knows that %s is only a part', (name, part) => expect(readSubtitle(official(name))[part]).toBe(true));

    test.each(['The.Godfather.Part.I.1972.BluRay', 'The.Forced.March.1989', 'Se7en.1995.1CD', 'Apollo.13.1995.CD.quality'])('takes %s as a whole one', (name) => {
        expect(readSubtitle(official(name)).half).toBe(false);
    });

    test('knows what is no subtitle', () => {
        expect(readSubtitle(subtitle('a', 'translate_eng_to_ara')).tool).toBe(true);
        expect(readSubtitle(labelled('a', 'Daily quota reached')).tool).toBe(true);
        expect(readSubtitle(labelled('a', 'The.Translator.2015.BluRay')).tool).toBe(false);
        expect(readSubtitle(subtitle('a', 'autopsy-2016')).tool).toBe(false);
    });

    test.each([
        ['Forced Vengeance.1982.BluRay', { forced: false, family: 'disc' }], ['[Forced] The.Film.2019.BluRay', { forced: true }], ['The.Film.2019.BluRay.Forced', { forced: true }],
        ['CAM.2018.1080p.WEB-DL', { family: 'web' }], ['The.Film.2019.CAM.x264', { family: 'cam' }], ['Uncut.Gems.2019.1080p.WEB-DL', { edition: null }], ['The.Film.2019.UNCUT.BluRay', { edition: 'unrated' }],
        ['Extended.Family.S01E02.WEB-DL', { edition: null, season: 1, episode: 2 }], ['المفتاح', { tool: false }], ['أدخل مفتاح API', { tool: true }], ['1917.2019.EXTENDED.BluRay', { edition: 'extended' }],
    ])('does not take the name of a film for a mark: %s', (name, facts) => expect(readSubtitle(labelled('a', name))).toMatchObject(facts));

    test('reads a mark next to the language', () => {
        expect(readSubtitle(subtitle('a', '1', { lang: 'English (Forced)' })).forced).toBe(true);
        expect(readSubtitle(subtitle('a', '1', { lang: 'eng' })).forced).toBe(false);
    });

    test.each([
        ['Show.1x2.1080p.WEB-DL', 1, 2], ['Show.01x12.HDTV', 1, 12], ['الحشاشين الموسم ١ الحلقة ٢ 1080p WEB-DL', 1, 2], ['الحشاشين موسم 1 حلقة 12', 1, 12], ['Show Season 1 Episode 3', 1, 3],
        ['Show.16x9.DVDRip', null, null], ['Show.S02E03.720p', 2, 3],
    ])('finds the episode of %s', (name, season, episode) => expect(readSubtitle(labelled('a', name))).toMatchObject({ season, episode }));

    test('reads a long text quickly', () => {
        const start = performance.now();
        readSubtitle(labelled('a', `A${'.'.repeat(200000)}Film`));
        expect(performance.now() - start).toBeLessThan(50);
    });

    test('says nothing about what nobody said', () => {
        expect(readSubtitle(subtitle('a', '12345'))).toEqual({
            name: null, group: null, family: null, service: null, edition: null, season: null, episode: null, title: null, fps: null, timingGroup: null,
            byContent: false, official: false, trusted: false, machine: false, hearing: false, forced: false, half: false, tool: false,
        });
    });
});

describe('the short name of a release', () => {
    it.each([
        ['Charade.1963.CRiTERiON.720p.BluRay.x264-CiNEFiLE', 'CRiTERiON 720p BluRay x264-CiNEFiLE'],
        ['Charade (1963) DVDRip (SiRiUs sHaRe)', 'DVDRip (SiRiUs sHaRe)'],
        ['Charade (1963)', 'Charade (1963)'],
        ['Charade.1963.srt', 'Charade 1963'],
        ['The.Show.S01E02.1080p.WEB-DL.DDP5.1.H.264-NTb.srt', 'S01E02 1080p WEB-DL DDP5.1 H.264-NTb'],
        ['The_Show_1x02_HDTV_XviD-LOL', '1x02 HDTV XviD-LOL'],
        ['Film.2019.BluRay.23.976.fps.7.1', 'BluRay 23.976 fps 7.1'],
        ['[Group] Film 2019 BluRay', '[Group] BluRay'],
        ['2012.2009.1080p.BluRay', '1080p BluRay'],
        ['Blade.Runner.2049.2017.2160p.UHD', '2160p UHD'],
        ['OpenSubtitles | Film.2019.WEB', 'OpenSubtitles · WEB'],
        ['The.Film.2006.2160p.UHD.BluRay.Remux.HDR.MULTi[Ben The Men]', '2160p UHD BluRay Remux HDR MULTi[Ben The Men]'],
        ['The Film (2006) DTS-HD MA 5.1 vs. U.S. cut', 'DTS-HD MA 5.1 vs. U.S. cut'],
        ['نسخة بلوراي', 'نسخة بلوراي'],
        ['', ''],
    ])('%s', (name, release) => {
        expect(nameRelease(name)).toBe(release);
    });

    it('takes no time for a text that is no name', () => {
        const started = Date.now();
        for (const text of ['('.repeat(1e5), 'a.'.repeat(1e5), '[a'.repeat(1e5), '1.'.repeat(1e5), ' ._'.repeat(1e5)]) nameRelease(text);
        expect(Date.now() - started).toBeLessThan(300);
    });
});

describe('the order of the subtitles', () => {
    test('keeps the order of the add-on when nothing is known', () => {
        expect(order([1, 2, 3, 4].map((id) => subtitle('a', String(id))))).toEqual([0, 1, 2, 3]);
        expect(rankSubtitles([], { film: { names: [] }, installed: [] })).toEqual([]);
    });

    test('takes the first of every add-on before the second of one', () => {
        expect(order([subtitle('a', '1'), subtitle('a', '2'), subtitle('b', '1'), subtitle('b', '2')])).toEqual([0, 2, 1, 3]);
    });

    test('is the same whatever add-on answers first', () => {
        const [a, b] = [[1, 2, 3].map((id) => subtitle('a', `a${id}`)), [1, 2, 3].map((id) => subtitle('b', `b${id}`))];
        const installed = [...a, ...b].map(({ id }) => id);
        const ids = (tracks) => rank(tracks, { installed }).map(({ track }) => track.id);
        expect(ids([...b, ...a])).toEqual(ids([...a, ...b]));
        expect(ids([b[0], a[0], b[1], a[1], b[2], a[2]])).toEqual(ids([...a, ...b]));
    });

    test('puts the release of the film first, then its source, then the unknown, then another source', () => {
        const tracks = [official('The.Film.2019.WEB-DL.x264-NTG'), official('The Film'), official('The.Film.2019.BluRay.x264-GECKOS'), official('The.Film.2019.720p.BluRay.x264-SPARKS')];
        expect(order(tracks)).toEqual([3, 2, 1, 0]);
    });

    test('puts one that was found by the content of the file first, and what has its timing in another language', () => {
        const english = { ...official('Film', { m: 'h', g: '4' }), lang: 'eng' };
        const tracks = [official('The.Film.2019.WEB-DL', { g: '9' }), official('Film B', { g: '9' }), official('Film C', { g: '4' }), official('Film D', { m: 'h', g: '4' })];
        expect(order(tracks, { everything: [...tracks, english] })).toEqual([3, 2, 1, 0]);
    });

    test('lets one in another language speak for those with its timing', () => {
        const english = { ...official('The.Film.2019.1080p.BluRay.x264-SPARKS', { g: '4' }), lang: 'eng' };
        const tracks = [official('Film B', { g: '9' }), official('Film C', { g: '4' })];
        expect(order(tracks)).toEqual([0, 1]);
        expect(order(tracks, { everything: [...tracks, english] })).toEqual([1, 0]);
    });

    test('does not trust the mark of the content when the name says another film', () => {
        const tracks = [official('The.Film.2019.WEB-DL.x264-NTG', { m: 'h' }), official('The.Film.2019.BluRay.x264-SPARKS')];
        expect(order(tracks)).toEqual([1, 0]);
    });

    test('puts another cut, a part, another episode and a tool under all the others', () => {
        const cut = [official('The.Film.2019.EXTENDED.BluRay.x264-SPARKS'), official('The.Film.2019.WEB-DL')];
        expect(order(cut)).toEqual([1, 0]);
        const parts = [subtitle('a', 'translate_ara'), official('The.Film.2019.BluRay.x264-SPARKS.CD1'), official('The.Film.2019.BluRay.forced'), official('The Film')];
        expect(order(parts)).toEqual([3, 1, 2, 0]);
        expect(rank(parts).map(({ isGood }) => isGood)).toEqual([true, false, false, false]);
        const episodes = [official('Show.S02E10.BluRay.x264-DEMAND'), official('Show.S03E10.HDTV.x264-LOL'), official('Show.S03.BluRay')];
        expect(order(episodes, { film: { names: ['Show.S03E10.BluRay.x264-DEMAND.mkv'], season: 3, episode: 10 } })[2]).toBe(0);
    });

    test('puts one a machine made under every one that a person made', () => {
        expect(order([labelled('a', 'The.Film.2019.BluRay.x264-SPARKS (AI)'), labelled('a', 'The.Film.2019.HDTV')])).toEqual([1, 0]);
    });

    test('puts the sounds after, unless they were asked for', () => {
        const tracks = [official('The.Film.2019.BluRay.x264-SPARKS.HI'), official('The.Film.2019.BluRay.x264-SPARKS')];
        expect(order(tracks)).toEqual([1, 0]);
        expect(order(tracks, { wish: { hearing: true } })).toEqual([0, 1]);
    });

    test('puts one that is sold with the film before the others that fit as well', () => {
        expect(order([labelled('a', 'The.Film.2019.BluRay.x264-GECKOS'), labelled('a', 'The.Film.2019.BluRay.Retail')])).toEqual([1, 0]);
    });

    test('puts the same file once among the best', () => {
        const tracks = ['a', 'b', 'c'].map((addon) => subtitle(addon, addon, { url: `https://dl.${addon}/file/1957000` })).concat(subtitle('d', 'd'));
        expect(order(tracks)).toEqual([0, 3, 1, 2]);
        expect(rank(tracks).map(({ isGood }) => isGood)).toEqual([true, true, false, false]);
    });

    test('believes what was heard and read before any name', () => {
        const tracks = [official('The.Film.2019.BluRay.x264-SPARKS'), official('The.Film.2019.WEB-DL'), official('The Film')];
        const checked = { [tracks[0].id]: { isBroken: true }, [tracks[1].id]: { timing: 0.9 }, [tracks[2].id]: { timing: 0.2 } };
        expect(order(tracks, { checked })).toEqual([1, 2, 0]);
    });
});

describe('whether a subtitle comes with the talk', () => {
    const fits = (tracks, checked = {}) => {
        const byId = Object.fromEntries(Object.entries(checked).map(([index, value]) => [tracks[index].id, value]));
        const ranked = rank(tracks, { checked: byId });
        return tracks.map((track) => ranked.find((one) => one.track === track).fit);
    };

    test('says only what is known', () => {
        const tracks = [
            official('The.Film.2019.1080p.BluRay.x264-SPARKS'), official('The.Film.2019.720p.BluRay.x264-SPARKS'), official('The.Film.2019.BluRay.x264-GECKOS'),
            official('The.Film.2019.WEB-DL.x264-NTG'), subtitle('a', '9'), subtitle('b', '9'),
        ];
        expect(fits(tracks)).toEqual(['likely', 'likely', 'likely', 'unknown', 'unknown', 'unknown']);
        // Only what was heard is certain, and a whole text says nothing about its timing.
        expect(fits(tracks, { 0: { timing: 0.4 }, 3: { timing: 0.95 }, 4: { isBroken: false } })).toEqual(['off', 'likely', 'likely', 'certain', 'unknown', 'unknown']);
    });

    test('is no question for one that is broken, a part or of another episode', () => {
        const tracks = [official('The.Film.2019.BluRay.x264-GECKOS'), official('The.Film.2019.BluRay.x264-SPARKS.forced'), official('The.Show.S01E02.BluRay.x264-SPARKS')];
        const ranked = rankSubtitles(tracks, { film: { names: ['The.Show.S01E01.BluRay.x264-SPARKS.mkv'] }, installed: [], checked: { [tracks[0].id]: { isBroken: true, timing: 1 } } });
        expect(ranked.map(({ fit }) => fit)).toEqual(['unfit', 'unfit', 'unfit']);
    });
});

describe('two groups of a timing', () => {
    const made = [official('The.Film.2019.1080p.BluRay.x264-SPARKS', { g: '1' }), official('The.Film.2019.1080p.BluRay.x264-SPARKS', { g: '2' })].map((one, index) => ({ ...one, lang: 'eng', id: `e${index}` }));
    const arabic = [official('Arabic Alpha', { g: '1' }), official('Arabic Beta', { g: '2' })];
    const rankWith = (everything) => rankSubtitles(arabic, { film: { names: [FILM] }, installed: arabic.map(({ id }) => id), everything }).map(({ track }) => track.id);

    test('prove nothing when as many speak for each, in whatever order they come', () => {
        expect(rankWith([...made, ...arabic])).toEqual(rankWith([...made.slice().reverse(), ...arabic]));
        expect(rankWith([...made, ...arabic])[0]).toBe(arabic[0].id);
    });
});
