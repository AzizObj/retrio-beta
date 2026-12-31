// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

const { START, follow, getJump, hasLeft } = loadSource('src/routes/Player/autoSkip.ts');

const part = (kind, from, to) => ({ kind, from: from * 1000, to: to * 1000, named: false });
const RECAP = part('recap', 0, 40);
const INTRO = part('intro', 100, 160);
const CREDITS = part('credits', 1200, 1260);

// Plays from one second to another, four times a second. A jump of the app ends the walk, as the player then goes there.
const play = (parts, course, from, to, speed = 1) => {
    for (let time = from * 1000; time <= to * 1000; time += 250 * speed) {
        course = follow(course, time);
        const jump = getJump(parts, course);
        if (jump !== null) return { course, jump };
    }
    return { course, jump: null };
};

describe('skipping an intro without a press', () => {
    it('jumps to the end of an intro as soon as the video plays into it, at every speed', () => {
        [0.25, 1, 2, 3].forEach((speed) => {
            const { jump } = play([INTRO], START, 90, 170, speed);
            expect(jump).toEqual({ kind: 'intro', from: expect.any(Number), to: 160000 });
            expect(jump.from).toBeLessThan(101000);
        });
    });

    it('starts with a recap that opens the episode, and takes the intro right behind it along', () => {
        expect(play([RECAP], START, 0, 50).jump).toEqual({ kind: 'recap', from: 0, to: 40000 });
        expect(play([RECAP, part('intro', 40.6, 95)], START, 0, 50).jump.to).toBe(95000);
        expect(play([RECAP, part('intro', 48, 95)], START, 0, 50).jump.to).toBe(40000);
    });

    it('skips the intro too after it skipped the recap', () => {
        const { course } = play([RECAP, INTRO], START, 0, 50);
        const landed = follow({ ...course, landed: 40000 }, 40000);
        expect(play([RECAP, INTRO], landed, 40.25, 170).jump.kind).toBe('intro');
    });

    it('jumps once, also when the player tells the old time again or lands a bit before the end', () => {
        const { course, jump } = play([INTRO], START, 90, 170);
        const after = { ...course, landed: jump.to };
        expect(getJump([INTRO], follow(after, jump.from + 200))).toBe(null);
        expect(play([INTRO], follow(after, 155000), 155.25, 170).jump).toBe(null);
    });

    it('leaves the intro alone when the viewer went there, forward, backward or to its first moment', () => {
        const inside = [follow(follow(START, 20000), 110000), follow(follow(START, 400000), 110000), follow(follow(START, 400000), 100000)];
        inside.forEach((course) => expect(play([INTRO], course, course.time / 1000 + 0.25, 170).jump).toBe(null));
    });

    it('still remembers that when the parts are known only later', () => {
        const course = play([], follow(follow(START, 400000), 110000), 110.25, 115).course;
        expect(play([INTRO], course, 115.25, 170).jump).toBe(null);
        // Nobody jumped here, so the answer that came late still helps.
        expect(play([INTRO], play([], START, 90, 115).course, 115.25, 170).jump.to).toBe(160000);
    });

    it('skips it for a viewer who went back to a moment before it', () => {
        const course = follow(follow(START, 400000), 95000);
        expect(play([INTRO], course, 95.25, 170).jump.to).toBe(160000);
    });

    it('skips the recap for a viewer who starts the episode over, but not for one who took the skip back', () => {
        const over = follow(follow(START, 400000), 0);
        expect(play([RECAP], over, 0.25, 50).jump.to).toBe(40000);
        const { course, jump } = play([RECAP, INTRO], START, 0, 50);
        const back = follow(follow({ ...course, landed: jump.to }, 40000), 42000);
        const kept = follow({ ...back, kept: jump.to }, jump.from);
        expect(play([RECAP, INTRO], kept, 0.25, 99).jump).toBe(null);
        expect(play([RECAP, INTRO], kept, 0.25, 170).jump.kind).toBe('intro');
        // The app may learn meanwhile that the recap is longer.
        expect(play([part('recap', 0, 50)], kept, 0.25, 99).jump).toBe(null);
    });

    it('offers the way back until the viewer goes somewhere else', () => {
        const { course, jump } = play([INTRO], START, 90, 170);
        const asked = { ...course, landed: jump.to };
        const there = follow(asked, 159800);
        const steps = [[asked, follow(asked, jump.from + 200)], [asked, there], [there, follow(there, 160050)]];
        expect(steps.map(([before, after]) => hasLeft(jump, before, after))).toEqual([false, false, false]);
        [0, 110000, 400000].forEach((time) => expect(hasLeft(jump, there, follow(there, time))).toBe(true));
    });

    it('never touches the credits, a preview or the last moments of an intro', () => {
        expect(play([CREDITS], START, 1190, 1270).jump).toBe(null);
        expect(play([part('preview', 1200, 1260)], START, 1190, 1270).jump).toBe(null);
        expect(play([INTRO], START, 157.5, 170).jump).toBe(null);
        expect(play([INTRO, part('credits', 160, 200)], START, 90, 170).jump.to).toBe(160000);
    });

    it('starts anew with another video', () => {
        const jumped = follow(follow(START, 400000), 110000);
        const next = follow(follow(jumped, null), 105000);
        expect(getJump([INTRO], next).to).toBe(160000);
        expect(getJump([INTRO], follow(jumped, null))).toBe(null);
    });
});
