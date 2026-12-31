// Copyright (C) 2026 The Noir Authors

import type { Download, DownloadedFilm } from 'stremio/common/Downloads';

// A download as the page shows it.
export type Shown = Pick<Download, 'id' | 'state' | 'done'> & {
    film: DownloadedFilm,
    // Whole, and 100 only when all of it is here.
    percent: number,
    total: number,
    // In bytes for one second, null when it does not move.
    speed: number | null,
    minutesLeft: number | null,
    // It tries again by itself, because nothing comes.
    stalled: boolean,
    reason: NonNullable<Download['reason']> | null,
    // Its pictures on this computer, for when there is no internet.
    poster: string | null,
    background: string | null,
    // Null until it can play.
    player: string | null,
};

const describe = ({ id, about, state, reason, size, done, speed, stalled, pictures }: Download, base: string, player: string | null): Shown => {
    const moves = state === 'running' && speed > 0;
    const getPicture = (name: string) => pictures.some(({ key, here }) => key === name && here) ? new URL(`/saved/${id}/${name}`, base).href : null;
    return {
        id,
        state,
        film: about.film,
        percent: state === 'ready' ? 100 : size > 0 ? Math.min(99, Math.floor(done / size * 100)) : 0,
        done,
        total: size,
        speed: moves ? speed : null,
        minutesLeft: moves && size > done ? Math.max(1, Math.round((size - done) / speed / 60)) : null,
        stalled: state === 'running' && stalled,
        reason: state === 'failed' ? reason ?? null : null,
        poster: getPicture('poster'),
        background: getPicture('background'),
        player,
    };
};

const ORDER: Download['state'][] = ['running', 'waiting', 'paused', 'failed'];

// The one on the tape: the one that the person chose, else the first that comes down, that waits, or that stopped.
export const chooseShown = (downloads: Shown[], chosen: string | null): Shown | null => {
    const open = downloads.filter(({ state }) => state !== 'ready');
    return open.find(({ id }) => id === chosen) ??
        ORDER.map((wanted) => open.find(({ state }) => state === wanted)).find((shown) => shown !== undefined) ??
        null;
};

// How much tape is on the reel that empties and on the one that fills, in the units of the drawing.
export const getReels = (percent: number): [number, number] => {
    const done = percent / 100;
    return [Math.sqrt((1 - done) * 10000 + done * 1156), Math.sqrt(done * 10000 + (1 - done) * 1156)];
};

export default describe;
