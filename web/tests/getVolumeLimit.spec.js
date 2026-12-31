// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */
const getVolumeLimit = require('../src/common/getVolumeLimit');

describe('volume limit', () => {
    it('allows audio boost in the desktop shell', () => {
        expect(getVolumeLimit(true)).toBe(200);
    });

    it('caps volume at 100 outside the desktop shell', () => {
        expect(getVolumeLimit(false)).toBe(100);
    });
});
