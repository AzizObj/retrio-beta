// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */

const loadSource = require('./loadSource');
const { default: getKeys } = loadSource('src/routes/Addons/getKeys.ts');
const { default: getTint } = loadSource('src/common/getTint.ts');

const addon = ({ installed = false, isProtected = false, ...behaviorHints } = {}) => ({ installed, flags: { protected: isProtected }, manifest: { behaviorHints } });

describe('what can be done with an add-on', () => {
    it('offers the settings of an installed one only when it has any', () => {
        expect(getKeys(addon({ installed: true, configurable: true }), true)).toEqual(['configure', 'remove', 'share']);
        expect(getKeys(addon({ installed: true, configurationRequired: true }), true)).toEqual(['configure', 'remove', 'share']);
        expect(getKeys(addon({ installed: true }), true)).toEqual(['remove', 'share']);
    });

    it('never offers to remove a protected one', () => {
        expect(getKeys(addon({ installed: true, isProtected: true }), true)).toEqual(['share']);
        expect(getKeys(addon({ installed: true, isProtected: true }), false)).toEqual(['installed', 'share']);
    });

    it('installs one from the lists, or configures it when it cannot be installed without that', () => {
        expect(getKeys(addon(), false)).toEqual(['install', 'share']);
        expect(getKeys(addon({ configurable: true }), false)).toEqual(['install', 'configure', 'share']);
        expect(getKeys(addon({ configurable: true, configurationRequired: true }), false)).toEqual(['configure', 'share']);
    });

    it('says that one is already installed', () => {
        expect(getKeys(addon({ installed: true, configurable: true }), false)).toEqual(['installed', 'remove', 'share']);
    });
});

describe('the color of an add-on', () => {
    const ids = Array.from({ length: 200 }, (_, index) => `org.example.addon${index}`);

    it('is the same every time', () => {
        for (const id of ids) expect(getTint(id)).toBe(getTint(id));
        expect(getTint('')).toBe('var(--tint-1)');
    });

    it('is one of the eight, and all of them are used', () => {
        const tints = Array.from(new Set(ids.map(getTint))).sort();
        expect(tints).toEqual(Array.from({ length: 8 }, (_, index) => `var(--tint-${index + 1})`));
    });
});
