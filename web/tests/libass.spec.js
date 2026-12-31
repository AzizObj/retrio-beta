// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const withoutLegacyLibass = require('../tools/webpack/withoutLegacyLibass');

const video = require.resolve('@stremio/stremio-video');
const resourcePath = require.resolve('@stremio/libass-wasm/dist/js/subtitles-octopus-assets', { paths: [video] });

describe('the library for styled subtitles', () => {
    it('is whole in the build, without its copy for old browsers', () => {
        const { legacyWorkerSource, ...needed } = require(resourcePath);
        const built = { exports: {} };
        new Function('module', withoutLegacyLibass.call({ resourcePath }))(built);
        expect(built.exports).toEqual(needed);
        expect(Object.keys(needed).sort()).toEqual(['defaultFont', 'wasmBinary', 'workerSource']);
        expect(legacyWorkerSource.length).toBeGreaterThan(4000000);
    });
});
