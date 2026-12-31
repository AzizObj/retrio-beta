// Copyright (C) 2026 The Noir Authors

import { isWorthAJump, partAt, type Kind, type Part } from './parts';

// What stands before the story. The credits have the card of the next episode.
const SKIPPED: Kind[] = ['recap', 'intro'];
// Two parts with less between them are one jump.
const BETWEEN = 1000;
// Playing never moves the time so far at once, also at the highest speed.
const JUMP = 2500;
const STEP_BACK = 500;
// Whoever goes here starts the episode over, and did not choose the recap that opens it.
const BEGINNING = 1000;

// Where the video is, where the last jump ended if there was one, and up to where the viewer took a skip back. All in milliseconds.
export type Course = { time: number | null, landed: number | null, kept: number };
export type Jump = { kind: Kind, from: number, to: number };

export const START: Course = { time: null, landed: null, kept: 0 };

export const follow = ({ time, landed, kept }: Course, next: number | null): Course => {
    // Another video starts, or this one again.
    if (time === null || next === null) return { ...START, time: next };
    const isJump = next - time > JUMP || time - next > STEP_BACK;
    if (!isJump) return { time: next, landed, kept };
    return { time: next, landed: next < BEGINNING ? null : next, kept };
};

// Whether the viewer went somewhere else after a skip, so that the way back is of no use any more.
export const hasLeft = ({ to }: Jump, before: Course, { time, landed }: Course) => {
    return time !== null && landed !== before.landed && Math.abs(time - to) > JUMP;
};

// Only what the video comes to by playing is skipped. Whoever jumps into a part wants to see it, or presses the button.
export const getJump = (parts: Part[], { time, landed, kept }: Course): Jump | null => {
    const part = partAt(parts, time);
    if (time === null || part === null || !SKIPPED.includes(part.kind) || !isWorthAJump(part, time)) return null;
    if (part.from < kept || landed !== null && landed >= part.from) return null;

    const to = parts.slice(parts.indexOf(part) + 1).reduce((end, { kind, from, to }) => {
        return SKIPPED.includes(kind) && from - end <= BETWEEN ? Math.max(end, to) : end;
    }, part.to);
    return { kind: part.kind, from: time, to };
};
