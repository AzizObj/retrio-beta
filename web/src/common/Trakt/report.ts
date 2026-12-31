// Copyright (C) 2026 The Noir Authors

import { GLANCE } from '../WatchProgress/rules';
import type { Title, Watch } from './engine';

// A longer step from one second to the next is a jump, so it was not watched.
const LONGEST_STEP = 2000;
const EVERY = 60 * 1000;
// Trakt counts a title as seen after 80%, and the credits of a long one can begin before that.
const DONE = 90;

// Follows one title for Trakt. Whoever only looks at it for a moment did not watch it, and Trakt hears nothing.
export const createReport = (title: Title, tell: (watch: Watch) => void) => {
    let last: number | null = null;
    let watched = 0;
    let progress = 0;
    let hasBegun = false;
    let isPlaying = false;
    let toldAt = 0;

    const say = (action: Watch['action']) => {
        toldAt = Date.now();
        tell({ ...title, action, progress });
    };

    return {
        tick: (time: number, duration: number | null, isPaused: boolean) => {
            if (duration === null || !(duration > 0)) return;
            watched += last === null ? 0 : Math.max(0, Math.min(time - last, LONGEST_STEP));
            last = time;
            progress = Math.max(0, Math.min(100, time / duration * 100));
            if (watched < GLANCE || isPaused) return;
            if (!isPlaying) {
                hasBegun = true;
                isPlaying = true;
                say('start');
            } else if (Date.now() - toldAt >= EVERY) {
                say('at');
            }
        },
        pause: () => {
            if (!isPlaying) return;
            isPlaying = false;
            say('pause');
        },
        stop: (isDone: boolean) => {
            if (!hasBegun) return;
            hasBegun = false;
            isPlaying = false;
            watched = 0;
            if (isDone) progress = Math.max(progress, DONE);
            say('stop');
        },
    };
};
