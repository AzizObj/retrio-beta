// Copyright (C) 2026 The Noir Authors

// The pictures of the seek bar, by step of the video: a JPEG data URL, or null when that one could not be made.
export type Pictures = Map<number, string | null>;

// While the mouse rests, the pictures of this many steps after it, in the way that it moves, are made too.
const AHEAD = 2;
// While the video plays, the bar is filled from far to near: a picture every 16 steps, then every 8, then every 4.
// Then a stand-in at most 2 steps away is there for any place, and only the picture of the place itself is left to make.
const SWEEP = [16, 8, 4];
// The pictures of the last videos stay, for one that is opened again.
const VIDEOS_KEPT = 3;

const kept = new Map<string, Pictures>();

// The same address with the same steps has the same pictures. A video with no address of its own keeps none.
export const keyOf = (stream: unknown, step: number) => {
    const url = typeof stream === 'object' && stream !== null ? (stream as { url?: unknown }).url : null;
    return typeof url === 'string' && url.length > 0 ? `${step}|${url}` : null;
};

export const keptPictures = (key: string | null): Pictures => new Map(key !== null ? kept.get(key) : undefined);

// Only the pictures, not the failures, which a short break of the network can give.
export const keepPictures = (key: string | null, pictures: Pictures) => {
    if (key === null) return;
    kept.delete(key);
    // Array.from and not a spread: the build turns a spread of a Map into an empty list.
    kept.set(key, new Map(Array.from(pictures).filter(([, image]) => typeof image === 'string')));
    while (kept.size > VIDEOS_KEPT) kept.delete(kept.keys().next().value as string);
};

// The first step ahead of `from` in the way of the mouse, 1 or -1, that has no picture yet; none past the video.
export const nextAhead = (from: number, way: number, last: number, known: Pictures): number | null => {
    for (let distance = 1; distance <= AHEAD; distance++) {
        const index = from + way * distance;
        if (index < 0 || index > last) return null;
        if (!known.has(index)) return index;
    }
    return null;
};

// The next step for the whole bar that has no picture yet, from the coarsest spread to the finest. None when all are made.
export const nextSweep = (last: number, known: Pictures): number | null => {
    for (const stride of SWEEP) {
        for (let index = 0; index <= last; index += stride) {
            if (!known.has(index)) return index;
        }
    }
    return null;
};
