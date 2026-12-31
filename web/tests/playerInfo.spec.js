// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const fs = require('fs');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { StaticRouter } = require('react-router-dom/server');
const loadSource = require('./loadSource');
const { formatSeasons } = loadSource('src/common/format.ts');
const { default: Links } = loadSource('src/components/MetaPreview/Links.tsx', { 'stremio/common/useTranslate': () => ({ stringWithPrefix: (name) => name }) });

const scores = { imdb: { rating: '9.0', url: 'https://www.imdb.com/title/tt0386676/' }, tomatoes: { percent: 81 }, letterboxd: { stars: 4.3, url: 'https://letterboxd.com/imdb/tt0386676/' }, trakt: { percent: 87, url: 'https://trakt.tv/shows/the-office' } };
const { default: TitleRatings } = loadSource('src/components/MetaPreview/TitleRatings.tsx', { 'stremio/common/Ratings': { FRESH: 60, useRatings: () => scores, useShownRatings: () => Object.keys(scores) } });

const groups = [{ category: 'Cast', links: [{ label: 'Alastair Stout', href: '#/search?search=Alastair%20Stout' }] }];
const draw = (props) => renderToStaticMarkup(React.createElement(StaticRouter, { location: '/' }, React.createElement(Links, { groups, ...props })));
const t = (key, { count }) => `${key} ${count}`;

describe('what a show is, in the player', () => {
    it('has no people or genres that leave the episode', () => {
        const html = draw({ plain: true });
        expect(html).toContain('Alastair Stout');
        expect(html).not.toMatch(/<a |href=|role="button"|tabindex/i);
        // The panel in the player asks for these, and gets no way to another page.
        const panel = fs.readFileSync('src/routes/Player/SideDrawer/SideDrawer.tsx', 'utf8');
        expect(panel).toContain('plainLinks={true}');
        expect(panel).not.toMatch(/navigate|returnTo|href=/);
    });

    it('opens every score on its own site, outside of the app', () => {
        const drawScores = (props) => renderToStaticMarkup(React.createElement(TitleRatings, { imdbId: 'tt0386676', kind: 'show', title: 'The Office', ...props })).match(/<a [^>]*>/g);
        const links = drawScores({ lacksImdb: true });
        expect(links).toHaveLength(4);
        expect(links[0]).toContain('imdb.com');
        links.forEach((link) => expect(link).toMatch(/href="https:\/\/[^"]+"[^>]*target="_blank"|target="_blank"[^>]*href="https:/));
        // The add-on of the title told that one already.
        expect(drawScores({ lacksImdb: false })).toHaveLength(3);
    });

    it('leads to the people on every other page', () => {
        expect(draw({})).toMatch(/<a [^>]*href="[^"]*search/);
    });

    it('counts the seasons, and not the specials', () => {
        expect(formatSeasons([{ season: 0 }, { season: 1 }, { season: 1 }, { season: 2 }], t)).toBe('DETAILS_SEASONS_COUNT 2');
        expect(formatSeasons([{ season: 0 }, {}], t)).toBeNull();
        expect(formatSeasons(null, t)).toBeNull();
    });
});
