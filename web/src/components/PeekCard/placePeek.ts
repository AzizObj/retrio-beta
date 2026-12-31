// Copyright (C) 2026 The Noir Authors

export type Box = { left: number, top: number, width: number, height: number };
export type Place = { left: number, top: number, width: number, originX: number, originY: number };

// The card is as wide as this many posters, between these widths in rem.
const GROWTH = 1.7;
const MIN_WIDTH = 20;
const MAX_WIDTH = 27;
// The room it keeps from the edges of the window, in rem.
const MARGIN = 0.75;

export const peekWidth = (poster: Box, viewWidth: number, rem: number) => {
    const wide = Math.min(Math.max(poster.width * GROWTH, MIN_WIDTH * rem), MAX_WIDTH * rem);
    return Math.min(wide, viewWidth - 2 * MARGIN * rem);
};

// Centers the card of this size on its poster, inside the bounds: the page beside the bars, in the window. The origin
// is the center of the poster as seen from the card, so the card grows out of it.
const placePeek = (poster: Box, size: { width: number, height: number }, bounds: Box, rem: number): Place => {
    const { width, height } = size;
    const margin = MARGIN * rem;
    const clamp = (start: number, length: number, from: number, room: number) => {
        return Math.min(Math.max(start, from + margin), Math.max(from + margin, from + room - margin - length));
    };
    const centerX = poster.left + poster.width / 2;
    const centerY = poster.top + poster.height / 2;
    const left = clamp(centerX - width / 2, width, bounds.left, bounds.width);
    const top = clamp(centerY - height / 2, height, bounds.top, bounds.height);
    return { left, top, width, originX: centerX - left, originY: centerY - top };
};

export default placePeek;
