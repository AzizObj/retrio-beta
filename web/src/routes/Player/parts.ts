// Copyright (C) 2026 The Noir Authors

export type Kind = 'recap' | 'intro' | 'credits' | 'preview';

// In milliseconds. `named` is what the video itself calls so, and the rest was heard.
export type Part = { kind: Kind, from: number, to: number, named: boolean };

// What the desktop app answers, from `intro/mod.rs`. The times are in seconds.
export type PartsAnswer = { playback: number, parts: Part[] };

// The credits that nothing of the story follows. The next episode can start after so many seconds of them.
export type Closing = { from: number, seconds: number };

const SECOND = 1000;
const SHORTEST = 5 * SECOND;
// The end of a part is not worth a jump.
const WORTH_A_JUMP = 3 * SECOND;
// Anything longer behind the credits can be a last scene, even a short one.
const NO_SCENE = 3 * SECOND;
// The last picture of the story often stands under the first music of the credits, so what was only heard waits longer.
const NAMED_CREDITS_SECONDS = 10;
const HEARD_CREDITS_SECONDS = 20;

export const readParts = (answer: PartsAnswer | null, duration: number | null, isEpisode: boolean): Part[] => {
    if (answer === null || duration === null) return [];
    let end = 0;
    return answer.parts
        // The story of a film goes on under the names that open it.
        .filter(({ kind }) => isEpisode || kind === 'credits')
        .sort((a, b) => a.from - b.from)
        // What was heard can reach a bit into the part before it.
        .map((part) => ({ ...part, from: Math.max(end, part.from * SECOND), to: end = Math.max(end, Math.min(duration, part.to * SECOND)) }))
        .filter(({ from, to }) => to - from >= SHORTEST);
};

export const getClosing = (parts: Part[], duration: number | null): Closing | null => {
    // A last scene can stand between two parts of the credits.
    const at = parts.map(({ kind }) => kind).lastIndexOf('credits');
    if (at === -1 || duration === null) return null;
    const credits = parts[at];
    // What comes next time is no part of this story.
    const preview = parts[at + 1];
    const beforePreview = preview ? preview.from - credits.to : 0;
    const end = preview ? preview.to : credits.to;
    if (beforePreview > NO_SCENE || duration - end > NO_SCENE) return null;
    return { from: credits.from, seconds: credits.named ? NAMED_CREDITS_SECONDS : HEARD_CREDITS_SECONDS };
};

export const partAt = (parts: Part[], time: number | null): Part | null =>
    time === null ? null : parts.find(({ from, to }) => time >= from && time < to) ?? null;

export const isWorthAJump = (part: Part | null, time: number | null) =>
    part !== null && time !== null && part.to - time > WORTH_A_JUMP;
