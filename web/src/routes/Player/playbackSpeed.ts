// Copyright (C) 2026 The Noir Authors

const SLOWEST = 0.1;
const FASTEST = 4;
const STEP = 0.25;
// Held down, the film runs at least this fast.
const HELD = 2;

// The next step on the scale of the keys, so a speed from the menu that lies between two steps goes to the nearer one.
const stepSpeed = (speed: number, direction: 1 | -1) => {
    const steps = Number((speed / STEP).toFixed(4));
    const next = direction === 1 ? Math.floor(steps) + 1 : Math.ceil(steps) - 1;
    const isPast = direction === 1 ? next * STEP > FASTEST : next * STEP < SLOWEST;
    if (isPast) return direction === 1 ? FASTEST : SLOWEST;
    return next * STEP;
};

export { SLOWEST, FASTEST, HELD, stepSpeed };
