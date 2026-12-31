// Copyright (C) 2026 The Noir Authors

/* global beforeEach, describe, expect, it */

const loadSource = require('./loadSource');

const SOURCE = '4K • 💎 • ⚡ • 🇸🇦';
const at = (id, videoId = id) => ({ metaRequest: { path: { id } }, streamRequest: { path: { id: videoId } } });
const LOADING = { type: 'Loading' };
const film = (name) => ({ type: 'Ready', content: { name, behaviorHints: { defaultVideoId: 'tt1' }, videos: [] } });

describe('the name of what plays', () => {
    let useHeading, names, own;
    beforeEach(() => {
        const load = (file) => loadSource(file, mocks);
        const mocks = { react: { useMemo: (make) => make() }, 'react-i18next': { useTranslation: () => ({ t: (key) => key }) }, 'stremio/common/Films': { useNameplate: (item) => ({ name: own ?? item?.name ?? '', logo: own === null ? item?.logo ?? null : null }) } };
        own = null;
        names = load('src/common/filmNames.ts');
        mocks['stremio/common/filmNames'] = names;
        useHeading = load('src/routes/Player/usePlayerHeading.ts').default;
    });

    it('is never the text of the source', () => {
        expect(useHeading({ title: SOURCE, metaItem: LOADING, selected: at('tt1') })).toEqual({ title: '', subtitle: [], line: '', logo: null });
        expect(useHeading({ title: SOURCE, metaItem: { type: 'Err' }, selected: at('tt1') }).title).toBe('');
        expect(useHeading({ title: SOURCE, metaItem: null, selected: at('tt1') }).title).toBe('');
    });

    it('is there before the player has read about the film', () => {
        names.rememberName('tt1', 'The Departed');
        expect(useHeading({ title: SOURCE, metaItem: LOADING, selected: at('tt1') })).toEqual({ title: 'The Departed', subtitle: [], line: 'The Departed', logo: null });
        // Another film has another name.
        expect(useHeading({ title: SOURCE, metaItem: LOADING, selected: at('tt2') }).title).toBe('');
    });

    it('comes with the logo of the page before, so nothing changes on the way to the film', () => {
        names.rememberName('tt1', 'The Departed');
        names.rememberArt('tt1', 'https://a.test/wide.jpg', 'https://a.test/logo.png');
        expect(useHeading({ title: SOURCE, metaItem: LOADING, selected: at('tt1') }).logo).toBe('https://a.test/logo.png');
        expect(useHeading({ title: SOURCE, metaItem: LOADING, selected: at('tt2') }).logo).toBeNull();
        // The logo is the English name.
        own = 'الراحلون';
        expect(useHeading({ title: SOURCE, metaItem: LOADING, selected: at('tt1') })).toEqual({ title: 'الراحلون', subtitle: [], line: 'The Departed', logo: null });
    });

    it('comes with the line of the episode that was chosen on the page before', () => {
        names.rememberName('tt3', 'A Series');
        names.rememberEpisode('tt3:1:2', { title: 'Second', season: 1, episode: 2 });
        expect(useHeading({ title: SOURCE, metaItem: LOADING, selected: at('tt3', 'tt3:1:2') }).subtitle).toContain('Second');
        expect(useHeading({ title: SOURCE, metaItem: LOADING, selected: at('tt3', 'tt3:1:3') }).subtitle).toEqual([]);
    });

    it('stays when the next episode opens', () => {
        const videos = [{ id: 'tt3:1:1', title: 'Pilot', season: 1, episode: 1 }];
        const ready = { type: 'Ready', content: { name: 'A Series', behaviorHints: { defaultVideoId: null }, videos } };
        const heading = useHeading({ title: 'A Series - Pilot (1x1)', metaItem: ready, selected: at('tt3', 'tt3:1:1') });
        expect(heading.title).toBe('A Series');
        expect(heading.subtitle).toContain('Pilot');
        expect(heading.line).toBe('A Series - Pilot (1x1)');
        expect(useHeading({ title: SOURCE, metaItem: LOADING, selected: at('tt3', 'tt3:1:2') }).title).toBe('A Series');
    });

    it('is the text of the link when somebody opens only a link', () => {
        const selected = { metaRequest: null, streamRequest: null };
        expect(useHeading({ title: 'holiday.mp4', metaItem: null, selected }).title).toBe('holiday.mp4');
    });

    it('is the name of the film once it is read', () => {
        expect(useHeading({ title: 'The Departed', metaItem: film('The Departed'), selected: at('tt1') }).title).toBe('The Departed');
    });

    it('is in Arabic only on the screen, for whoever wants it so', () => {
        own = 'الراحلون';
        expect(useHeading({ title: 'The Departed', metaItem: film('The Departed'), selected: at('tt1') })).toEqual({ title: 'الراحلون', subtitle: [], line: 'The Departed', logo: null });
        expect(names.getKnownName('tt1')).toBe('The Departed');
        // And from the first moment, so the name on the screen never changes back and forth.
        expect(useHeading({ title: SOURCE, metaItem: LOADING, selected: at('tt1') })).toEqual({ title: 'الراحلون', subtitle: [], line: 'The Departed', logo: null });
    });
});
