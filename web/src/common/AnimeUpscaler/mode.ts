// Copyright (C) 2026 The Noir Authors

import { room } from '../People/room';

// The same names as in the desktop app, in `upscaler/mode.rs`.
export const MODES = ['off', 'natural', 'bold'] as const;

export type Mode = typeof MODES[number];

const STORAGE_KEY = 'animeUpscaler';

export const readMode = (): Mode => {
    const saved = room.getItem(STORAGE_KEY);
    return MODES.find((mode) => mode === saved) ?? 'off';
};

export const saveMode = (mode: Mode) => {
    try {
        room.setItem(STORAGE_KEY, mode);
    } catch (e) {
        console.error('AnimeUpscaler', 'Failed to save the mode', e);
    }
};
