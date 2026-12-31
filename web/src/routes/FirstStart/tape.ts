// Copyright (C) 2026 The Noir Authors

export const PAGE = '0 0 1920 1040';

// Where the three things of a page stand, from the first to read on.
export const PLACES = [440, 960, 1480];

const loop = (x: number, y: number) =>
    `H${x - 150}C${x - 46} ${y} ${x + 62} ${y} ${x + 62} ${y - 66}C${x + 62} ${y - 126} ${x - 62} ${y - 126} ${x - 62} ${y - 66}C${x - 62} ${y} ${x + 46} ${y} ${x + 150} ${y}`;

// The tape under them turns over once between two, and goes on past both sides of a wide window.
export const drawTape = (y: number, loops: number[] = [700, 1220]) =>
    `M-1600 ${y - 36}H-40C180 ${y - 36} 240 ${y} 400 ${y}${loops.map((x) => loop(x, y)).join('')}H1520C1680 ${y} 1740 ${y + 36} 1960 ${y + 36}H3520`;
