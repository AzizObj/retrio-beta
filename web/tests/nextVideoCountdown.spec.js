// Copyright (C) 2026 The Noir Authors

/* global describe, test, expect */

const { getSeenCredits, getSecondsLeft } = require('./loadSource')('src/routes/Player/NextVideoPopup/countdown.ts');

const SECOND = 1000;
const OUTRO = 2600 * SECOND;
const DURATION = 2700 * SECOND;

const play = (times, outro = OUTRO, duration = DURATION, { speed = 1, creditsSeconds = 10 } = {}) => {
    let lastTime = null;
    let seen = 0;
    return times.map((seconds) => {
        const time = seconds * SECOND;
        seen = getSeenCredits({ time, lastTime, outro, seen, speed });
        lastTime = time;
        return getSecondsLeft({ time, duration, outro, seen, creditsSeconds, speed });
    });
};

describe('next video countdown', () => {
    test('gives ten seconds of the credits', () => {
        expect(play([2600, 2601, 2604, 2607, 2610, 2611])).toEqual([10, 9, 6, 3, 0, 0]);
    });

    test('counts through to the same moment when it opens before the credits', () => {
        expect(play([2580, 2581, 2599, 2600.2, 2601])).toEqual([30, 29, 11, 10, 9]);
    });

    test('a video that stands still does not count down', () => {
        expect(play([2603, 2603, 2603])).toEqual([10, 10, 10]);
    });

    test('a jump inside the credits gives all the seconds again', () => {
        expect(play([2600, 2602, 2640, 2641])).toEqual([10, 8, 10, 9]);
        expect(play([2600, 2608, 2601, 2602])).toEqual([10, 10, 10, 9]);
    });

    test('a jump back out of the credits counts from the film again', () => {
        expect(play([2600, 2602, 2590, 2591])).toEqual([10, 8, 20, 19]);
    });

    test('credits shorter than the countdown end with the video', () => {
        expect(play([2694, 2696], 2694 * SECOND)).toEqual([6, 4]);
    });

    test('without credits it counts to the very end of the video', () => {
        expect(play([2665, 2699.2, 2700], null)).toEqual([35, 1, 0]);
    });

    test('counts the seconds of the person when the video plays faster or slower', () => {
        expect(play([2600, 2602, 2608, 2613, 2618, 2620], OUTRO, DURATION, { speed: 2 })).toEqual([10, 9, 6, 4, 1, 0]);
        expect(play([2600, 2604, 2608], OUTRO, DURATION, { speed: 4 })).toEqual([10, 9, 8]);
        expect(play([2600, 2601, 2605], OUTRO, DURATION, { speed: 0.5 })).toEqual([10, 8, 10]);
        expect(play([2680], null, DURATION, { speed: 2 })).toEqual([10]);
    });

    test('goes on from the same second when the speed changes', () => {
        const fast = getSeenCredits({ time: OUTRO + 2 * SECOND, lastTime: OUTRO, outro: OUTRO, seen: 5 * SECOND, speed: 2 });
        expect(fast).toBe(6 * SECOND);
        const left = (speed) => getSecondsLeft({ time: OUTRO + 12 * SECOND, duration: DURATION, outro: OUTRO, seen: fast, creditsSeconds: 10, speed });
        expect([left(2), left(1), left(0.5)]).toEqual([4, 4, 4]);
    });

    test('credits that were only heard give more time', () => {
        expect(play([2600, 2601], OUTRO, DURATION, { creditsSeconds: 20 })).toEqual([20, 19]);
    });

    test('says nothing when the video tells neither its length nor its credits', () => {
        expect(play([10], null, null)).toEqual([null]);
    });
});
