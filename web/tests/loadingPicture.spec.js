// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const loadSource = require('./loadSource');

const LIGHT = 'https://image.tmdb.org/t/p/w1280/a.jpg';
const SHARP = 'https://image.tmdb.org/t/p/original/a.jpg';
const OTHER = 'https://images.metahub.space/background/medium/tt1/img';

const load = (file, ready) => loadSource(file, { 'stremio/components/PeekCard/preparePeek': { isDecoded: (url) => ready.includes(url), decodePicture: () => Promise.resolve() } }).default;
const pictures = (element) => (renderToStaticMarkup(element).match(/src="[^"]+"/g) ?? []).map((found) => found.slice(5, -1));

describe('the picture while a film loads', () => {
    const show = (url, ready = []) => pictures(React.createElement(load('src/routes/Player/LoadingPicture/LoadingPicture.tsx', ready), { url }));

    it('is the sharp one from the first frame when the page before showed it', () => {
        expect(show(LIGHT, [LIGHT, SHARP])).toEqual([SHARP]);
    });

    it('is the light one while the sharp one is not there yet', () => {
        expect(show(LIGHT, [LIGHT])).toEqual([LIGHT]);
    });

    it('stays as it is when there is no sharper one', () => {
        expect(show(OTHER, [OTHER])).toEqual([OTHER]);
    });

    it('is not there for a film without a picture', () => {
        for (const url of [null, undefined, '']) expect(show(url)).toEqual([]);
    });
});

describe('the wide picture of a page', () => {
    it('begins with the light one, which the page waited for', () => {
        expect(pictures(React.createElement(load('src/components/Scene/WidePicture.tsx', [LIGHT, SHARP]), { url: LIGHT }))).toEqual([LIGHT]);
    });
});

describe('the pictures of a title', () => {
    const { getKnownArt, rememberArt } = loadSource('src/common/filmNames.ts');

    it('are known after its page', () => {
        rememberArt('tt1', LIGHT, undefined);
        expect(getKnownArt('tt1')).toEqual({ background: LIGHT, logo: null });
        expect(getKnownArt('tt2')).toBeNull();
        expect(getKnownArt(undefined)).toBeNull();
    });
});
