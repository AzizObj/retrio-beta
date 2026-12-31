// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */
const loadSource = require('./loadSource');

const { default: getCassetteNumber } = loadSource('src/common/getCassetteNumber.ts');
const { getBacking, getCut, getFrame, keepInside, START, zoomTo } = loadSource('src/components/PlacePicture/place.ts');
const { findChanges, readFields } = loadSource('src/routes/Settings/ManageProfiles/EditProfile/fields.ts');
const { getTape, STEP } = loadSource('src/routes/UserProfiles/People/tape.ts');

const HASH = 'a'.repeat(64);

describe('the cassette of a person', () => {
    it('is the number of the account, and the two old ones past ten start again', () => {
        expect([0, 3, 9, 10, 11].map(getCassetteNumber)).toEqual([0, 3, 9, 0, 1]);
    });

    it('is the plain one when there is no number we know', () => {
        expect([undefined, null, -1, 12, 1.5, NaN, '3'].map(getCassetteNumber)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    });
});

describe('placing a picture', () => {
    const wide = { width: 1600, height: 900 };
    const tall = { width: 600, height: 2400 };

    it('starts with the middle of the picture, as large as it goes', () => {
        expect(getCut(START, wide)).toEqual({ x: 350, y: 0, side: 900 });
        expect(getCut(START, tall)).toEqual({ x: 0, y: 900, side: 600 });
    });

    it('never leaves a part of the square empty', () => {
        const place = keepInside({ x: 9, y: 9, zoom: 1 }, wide);
        expect(place.y).toBe(0);
        expect(getCut(place, wide).x).toBeCloseTo(0);
        const cut = getCut(keepInside({ x: -9, y: -9, zoom: 4 }, tall), tall);
        expect(cut.x + cut.side).toBeCloseTo(600);
        expect(cut.y + cut.side).toBeCloseTo(2400);
    });

    it('zooms from 1 to 4 around the middle of the square', () => {
        const place = zoomTo({ x: 0.2, y: 0, zoom: 1 }, 2, wide);
        expect(place).toEqual({ x: 0.4, y: 0, zoom: 2 });
        expect(zoomTo(place, 99, wide).zoom).toBe(4);
        expect(zoomTo(place, 0, wide).zoom).toBe(1);
    });

    it('shows on the cover what it cuts', () => {
        const place = keepInside({ x: 0.3, y: -0.2, zoom: 2 }, wide);
        const [cut, frame] = [getCut(place, wide), getFrame(place, wide)];
        expect(-frame.x / frame.width).toBeCloseTo(cut.x / wide.width);
        expect(-frame.y / frame.height).toBeCloseTo(cut.y / wide.height);
        expect(1 / frame.width).toBeCloseTo(cut.side / wide.width);
    });

    it('puts a color behind a picture that can be seen through', () => {
        expect(getBacking([10, 10, 10, 255])).toBe(null);
        expect(getBacking([10, 10, 10, 255, 0, 0, 0, 0])).toBe('light');
        expect(getBacking([250, 250, 250, 255, 0, 0, 0, 0])).toBe('dark');
        expect(getBacking([0, 0, 0, 0])).toBe('light');
    });
});

describe('what a profile still has to keep', () => {
    const profile = { _id: '1', name: 'Lina ', avatar: 11, gravatar: `https://gravatar.com/avatar/${HASH}?s=80`, canManageAddons: false };
    const fields = readFields(profile);

    it('is nothing when nobody changed anything', () => {
        expect(findChanges(profile, fields)).toBe(null);
        expect(findChanges({ _id: '2', name: 'Sami' }, readFields({ _id: '2', name: 'Sami' }))).toBe(null);
    });

    it('is only what changed', () => {
        expect(findChanges(profile, { ...fields, name: ' Lina B ' })).toEqual({ name: 'Lina B' });
        expect(findChanges(profile, { ...fields, canManageAddons: true })).toEqual({ canManageAddons: true });
    });

    it('never is an empty name', () => {
        expect(findChanges(profile, { ...fields, name: '  ' })).toBe(null);
    });

    it('takes the Gravatar away when one of the ten is chosen', () => {
        expect(findChanges(profile, { ...fields, avatar: 0, gravatarHash: null })).toEqual({ avatar: 0, gravatarHash: '' });
    });
});

describe('the tape of the people', () => {
    it('has a loop between every two', () => {
        [1, 2, 6].forEach((count) => {
            const { width, path } = getTape(count);
            expect(width).toBe(count * STEP);
            expect((path.match(/C/g) ?? []).length).toBe(2 + (count - 1) * 3);
            expect(path).not.toContain('NaN');
        });
    });
});
