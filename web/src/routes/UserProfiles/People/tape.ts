// Copyright (C) 2026 The Noir Authors

// The place of one person, in units of the drawing. A unit is one pixel in a window of 1920.
const STEP = 400;
// Past every edge of a window.
const FAR = 4000;
const FLOOR = 140;

// One tape for a row of people: it comes in from the side, makes a loop between every two, and goes out again.
const getTape = (count: number) => {
    const people = Math.max(count, 1);
    const width = people * STEP;
    const loops = Array.from({ length: people - 1 }, (_, index) => {
        const x = (index + 1) * STEP;
        return `H${x - 144}C${x - 44} ${FLOOR} ${x + 58} ${FLOOR} ${x + 58} ${FLOOR - 64}C${x + 58} ${FLOOR - 120} ${x - 58} ${FLOOR - 120} ${x - 58} ${FLOOR - 64}C${x - 58} ${FLOOR} ${x + 44} ${FLOOR} ${x + 100} ${FLOOR}`;
    }).join('');
    const start = STEP / 2 - 86;
    const end = width - STEP / 2 + 130;

    return {
        width,
        path: `M${-FAR} ${FLOOR - 36}H${start - 280}C${start - 180} ${FLOOR - 36} ${start - 120} ${FLOOR} ${start} ${FLOOR}${loops}H${end}C${end + 100} ${FLOOR} ${end + 160} ${FLOOR + 36} ${end + 280} ${FLOOR + 36}H${width + FAR}`,
    };
};

export { STEP };
export { getTape };
