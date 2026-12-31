// Copyright (C) 2026 The Noir Authors

export type Opening = {
    // Where the open tape starts.
    left: number,
    // How far the tapes before it and after it slide.
    before: number,
    after: number,
};

// Half a pixel is lost in the rounding of a row that is exactly full.
const SLACK = 0.5;

// As many as fit when none is narrower than `tape`.
export const getCount = (width: number, tape: number, gap: number): number => {
    return Math.max(1, Math.floor((width + gap) / (tape + gap)));
};

export const getTape = (width: number, count: number, gap: number): number => (width - gap * (count - 1)) / count;

// In rem: what stands around the poster of a closed tape.
const FRAME = 0.4;

// The poster of a closed tape beside the cover that it opens to: the cover grows out of it.
export const getSmall = (tape: number, cover: number, rem: number): number => (tape - 2 * FRAME * rem) / cover;

// How much of the tapes beside the open one stays in sight at least, so the mouse can always go on to them.
const PEEK = 1 / 4;

// The room that a tape beside the open one gets: all that it needs, when the shelf has that much.
const getRoom = (width: number, tape: number, gap: number, open: number): number => {
    return Math.max(gap + tape * PEEK, Math.min(gap + tape, (width - open) / 2));
};

// The open tape takes the places of a whole number of tapes, so the others slide by whole places: all of them stay in line,
// and none is cut at the end of the shelf. A shelf without room for that gives it what is left beside a part of its neighbors.
export const getOpen = (width: number, count: number, tape: number, gap: number, wanted: number, least: number): number => {
    if (count === 1) return Math.min(width, wanted);
    const places = Math.min(Math.ceil((wanted + gap - SLACK) / (tape + gap)), count - 2);
    const inLine = places * (tape + gap) - gap;
    return inLine >= least ? inLine : Math.min(wanted, width - 2 * (gap + tape * PEEK));
};

// A tape opens towards the end of the shelf when there is room for it, and towards the start when there is not. In the
// middle of a narrow shelf neither has room, and the open tape stands near the end.
export const getOpening = (place: number, width: number, tape: number, gap: number, open: number): Opening => {
    const start = place * (tape + gap);
    const end = start + tape;
    const hasNext = end + gap + tape <= width + SLACK;
    const room = getRoom(width, tape, gap, open);
    const first = place > 0 ? room : 0;
    const last = width - open - (hasNext ? room : 0);
    const left = start <= last + SLACK ? start :
        end - open >= first - SLACK ? end - open :
            Math.max(0, last);

    return { left, before: left - start, after: left + open - end };
};

export const toShelves = <T>(items: T[], count: number): T[][] => {
    return Array.from({ length: Math.ceil(items.length / count) }, (_, shelf) => items.slice(shelf * count, (shelf + 1) * count));
};
