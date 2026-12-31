// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const fs = require('fs');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { StaticRouter } = require('react-router-dom/server');
const loadSource = require('./loadSource');

const { default: isWhole } = loadSource('src/components/Case/isWhole.ts');
const { default: Case } = loadSource('src/components/Case/Case.tsx');
const nothing = () => null;
const { default: MetaItem } = loadSource('src/components/MetaItem/MetaItem.tsx', {
    'react-i18next': { useTranslation: () => ({ t: (key, values) => values ? `${key} ${values.number}` : key }) },
    'stremio-router': { useNavigateWithOrigin: () => ({ navigateWithOrigin: () => undefined }) },
    'stremio/components/ActionMenu': () => React.createElement('button', { 'aria-haspopup': 'menu' }),
    'stremio/components/Case': Case,
    'stremio/components/PeekCard': { default: nothing, usePeek: () => ({ open: false, close: nothing, onPosterPoint: nothing, onCardEnter: nothing, onLeave: nothing }) },
});
// The card asks the page whether the names are hidden.
global.document = { documentElement: { dataset: {} } };

const PAGE = '#/detail/movie/tt1/tt1';
const draw = (props) => renderToStaticMarkup(React.createElement(StaticRouter, { location: '/' }, React.createElement(MetaItem, { name: 'Dune', href: PAGE, poster: 'https://a.test/1.jpg', ...props })));
const count = (html, what) => html.split(what).length - 1;

describe('the case of a title', () => {
    it('fills up with a poster that is nearly of its shape, and holds any other one whole', () => {
        const box = 1 / 1.464;
        expect(isWhole(580 / 859, box)).toBe(false);
        expect(isWhole(2 / 3, box)).toBe(false);
        expect(isWhole(1, box)).toBe(true);
        expect(isWhole(16 / 9, box)).toBe(true);
        expect(isWhole(0.5, box)).toBe(true);
    });

    it('cuts nothing when a size is not known yet', () => {
        [[0, 0.68], [0.68, 0], [NaN, 0.68], [0.68, Infinity]].forEach(([picture, box]) => expect(isWhole(picture, box)).toBe(false));
    });

    it('has its name printed on it only when there is no poster', () => {
        const print = (sources) => renderToStaticMarkup(React.createElement(Case, { sources, name: 'Dune' }));
        expect(print([null, 'https://a.test/1.jpg'])).not.toContain('Dune');
        expect(print([null, undefined, ''])).toContain('Dune');
    });
});

describe('a card', () => {
    it('opens the title, and has nothing else to press on a title that was not started', () => {
        const html = draw({});
        expect(count(html, 'href=')).toBe(1);
        expect(html).toContain('/detail/movie/tt1/tt1');
        expect(count(html, '<button')).toBe(0);
    });

    it('goes on with a started title from the reel in the middle, and from nowhere else', () => {
        const html = draw({ playHref: `${PAGE}?play=1`, progress: 40, caption: '1 h left' });
        const presses = html.match(/<a [^>]*>/g).map((tag) => [/aria-label="([^"]*)"/.exec(tag)[1], tag.includes('play=1')]);
        expect(presses).toEqual([['Dune · 1 h left', false], ['LIBRARY_RESUME · Dune · 1 h left', true]]);
        expect(html).toContain('stroke-dasharray="40 100"');
        expect(html).toContain('scaleX(0.4)');
    });

    it('never shows more than the whole film as watched', () => {
        expect(draw({ playHref: PAGE, progress: 140 })).toContain('scaleX(1)');
    });

    it('tells of new episodes before it tells that all was watched', () => {
        const html = draw({ newVideos: 3, watched: true });
        expect(html).toContain('CARD_NEW 3');
        expect(html).not.toContain('LIBRARY_WATCHED');
        expect(draw({ watched: true })).toContain('LIBRARY_WATCHED');
    });

    it('says what is new to who cannot see the tab', () => {
        expect(draw({ newVideos: 3 })).toContain('aria-label="Dune · CARD_NEW 3"');
        expect(draw({ watched: true })).toContain('aria-label="Dune · LIBRARY_WATCHED"');
    });

    it('tells a page which one was pressed', () => {
        expect(draw({ 'data-index': 4 })).toMatch(/<a [^>]*data-index="4"/);
    });

    it('keeps the menu for the right button of the mouse', () => {
        const html = draw({ options: [{ label: 'Details', value: 'details' }] });
        expect(count(html, '<button')).toBe(1);
        const styles = fs.readFileSync('src/components/MetaItem/MetaItem.less', 'utf8').replace(/\r\n/g, '\n');
        expect(styles).toMatch(/\.menu-place \{[^}]*opacity: 0;[^}]*pointer-events: none;/);
    });
});

describe('a title of a list', () => {
    it('has its own name and poster on the card, whatever the row gives along', () => {
        const seen = {};
        const { default: CatalogItem } = loadSource('src/components/CatalogItem/CatalogItem.tsx', {
            'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
            'stremio/common/Films': { useName: () => 'كثيب', usePosters: (item, poster) => ['https://a.test/ar.jpg', poster] },
            'stremio/common/getMetaDetailsHref': { __esModule: true, default: () => '#/dune' },
            'stremio/components/MetaItem': { __esModule: true, default: (props) => Object.assign(seen, props) && null },
            'stremio/components/TitleWindow': { useAboutTitle: () => ({ years: '2021', trailer: null, toggleLibrary: () => undefined }) },
            'stremio-router': { useNavigateWithOrigin: () => ({ navigateWithOrigin: () => undefined }) },
        });
        const item = { id: 'tt1', name: 'Dune', poster: 'https://a.test/en.jpg', posterShape: 'poster', deepLinks: {} };
        renderToStaticMarkup(React.createElement(CatalogItem, { ...item, catalogItem: item }));
        expect(seen).toMatchObject({ name: 'كثيب', caption: '2021', posters: ['https://a.test/ar.jpg', 'https://a.test/en.jpg'] });
        renderToStaticMarkup(React.createElement(CatalogItem, { ...item, catalogItem: item, caption: 'Film, 2021' }));
        expect(seen.caption).toBe('Film, 2021');
    });
});

describe('what goes on with a title of the library', () => {
    const watch = { caption: null, percent: 0, place: null, playerHref: null, newEpisodeHref: null };
    const deepLinks = { metaDetailsVideos: '#/show', metaDetailsStreams: '#/show/old', player: null };

    // The three ways to go on with it: its label, its menu and the bigger card.
    const ways = (told, props) => {
        const seen = {};
        const LibItem = loadSource('src/components/LibItem/LibItem.js', {
            'stremio/common/Films': { useName: ({ name }) => name, usePosters: (item, poster) => [null, poster] },
            'stremio/common/getMetaDetailsHref': { default: () => '#/show' },
            'stremio/common/usePreparedFilm': { default: () => undefined },
            'stremio/components/MetaItem': { default: ({ playHref, peek }) => {
                Object.assign(seen, { label: playHref, card: peek.deepLinks.player });
                return null;
            } },
            './toPreview': { default: (item) => item },
            './useLibItemMenu': { default: ({ playHref }) => {
                seen.menu = playHref;
                return { options: [], onSelect: () => undefined };
            } },
            './useWatchCard': { default: () => ({ ...watch, ...told }) },
        });
        renderToStaticMarkup(React.createElement(LibItem, { _id: 'tt1', name: 'Show', notifications: {}, deepLinks, peek: {}, ...props }));
        return seen;
    };
    const all = (href) => ({ label: href, menu: href, card: href });

    it('is the same everywhere', () => {
        expect(ways({ percent: 40 })).toEqual(all('#/show/old?play=1'));
        expect(ways({ newEpisodeHref: '#/show/new' })).toEqual(all('#/show/new?play=1'));
    });

    it('is there for a title that is still at its beginning', () => {
        expect(ways({}, { started: true })).toEqual(all('#/show/old?play=1'));
    });

    it('is the link that played last when there is no page to choose from', () => {
        expect(ways({ percent: 40, playerHref: '#/player/1' }, { deepLinks: { ...deepLinks, metaDetailsStreams: null } })).toEqual(all('#/player/1'));
    });

    it('is not offered by the label of a title that was seen to its end', () => {
        expect(ways({ playerHref: '#/player/1' })).toEqual({ label: null, menu: '#/show/old?play=1', card: '#/show/old?play=1' });
    });
});
