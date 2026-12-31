// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');
const { FASTEST, SLOWEST, stepSpeed } = loadSource('src/routes/Player/playbackSpeed.ts');
const { default: createVolumeWheel } = loadSource('src/routes/Player/volumeWheel.ts');

describe('the keys of the speed', () => {
    it('go a quarter at a time', () => {
        expect(stepSpeed(1, 1)).toBe(1.25);
        expect(stepSpeed(1, -1)).toBe(0.75);
        expect(stepSpeed(1.25, -1)).toBe(1);
    });

    it('go to the nearer quarter from a speed between two', () => {
        expect(stepSpeed(1.1, 1)).toBe(1.25);
        expect(stepSpeed(1.1, -1)).toBe(1);
        expect(stepSpeed(0.30000000000000004, -1)).toBe(0.25);
    });

    it('never slow a fast film with the faster key, nor the other way', () => {
        for (const speed of [0.1, 0.2, 0.25, 1, 2, 2.5, 3.9, 4]) {
            expect(stepSpeed(speed, 1)).toBeGreaterThanOrEqual(speed);
            expect(stepSpeed(speed, -1)).toBeLessThanOrEqual(speed);
        }
        expect(stepSpeed(4, 1)).toBe(FASTEST);
        expect(stepSpeed(0.25, -1)).toBe(SLOWEST);
        expect(stepSpeed(0.1, -1)).toBe(SLOWEST);
    });
});

describe('the wheel over the film', () => {
    it('is a step for each notch', () => {
        const turn = createVolumeWheel();
        expect(turn({ deltaX: 0, deltaY: -100 })).toBe(1);
        expect(turn({ deltaX: 0, deltaY: 100 })).toBe(-1);
    });

    it('is a step for each notch when Windows turns whole pages or lines', () => {
        const turn = createVolumeWheel();
        expect(turn({ deltaX: 0, deltaY: -1, deltaMode: 2 })).toBe(1);
        expect(turn({ deltaX: 0, deltaY: 3, deltaMode: 1 })).toBe(-1);
    });

    it('does nothing when it goes to the side', () => {
        const turn = createVolumeWheel();
        expect(turn({ deltaX: 100, deltaY: 0 })).toBe(0);
        expect(turn({ deltaX: -100, deltaY: 12 })).toBe(0);
        expect(turn({ deltaX: 0, deltaY: 0 })).toBe(0);
    });

    it('gathers the small parts of a touchpad, and starts anew when it turns', () => {
        const turn = createVolumeWheel();
        const small = (deltaY) => turn({ deltaX: 0, deltaY });
        expect([small(-10), small(-10), small(-10)]).toEqual([0, 0, 1]);
        expect([small(-20), small(20), small(20)]).toEqual([0, 0, -1]);
    });
});
