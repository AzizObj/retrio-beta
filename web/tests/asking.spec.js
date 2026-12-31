// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const loadSource = require('./loadSource');

const film = (videoId) => ({ id: 'tt1', type: 'series', name: 'Series', videoId, season: 1, episode: 1 });

describe('what the add-ons are asked for', () => {
    it('belongs to one episode of one account, and ends with the answer', () => {
        let account = 'one';
        const { startAsking, useIsAsked } = loadSource('src/common/Downloads/asking.ts', {
            react: { ...React, useSyncExternalStore: (subscribe, get) => get() },
            './engine': { getDownloadsAccount: () => account },
        });
        const Probe = ({ of }) => String(useIsAsked(of));
        const isAsked = (of) => renderToStaticMarkup(React.createElement(Probe, { of })) === 'true';

        const end = startAsking(film('tt1:1:1'));
        expect(startAsking(film('tt1:1:1'))).toBe(null);
        expect(isAsked(film('tt1:1:1'))).toBe(true);
        expect(isAsked(film('tt1:1:2'))).toBe(false);
        expect(isAsked(null)).toBe(false);

        const endOther = startAsking(film('tt1:1:2'));
        endOther();
        expect(isAsked(film('tt1:1:1'))).toBe(true);

        // Somebody else is here when the answer comes, and it still ends the same question.
        account = 'two';
        expect(isAsked(film('tt1:1:1'))).toBe(false);
        end();
        account = 'one';
        expect(isAsked(film('tt1:1:1'))).toBe(false);
    });
});
