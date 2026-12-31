// Copyright (C) 2026 The Noir Authors

import type { Palette } from './palette';
import type { Scene } from './scenes';

type Look = {
    palette: Palette,
    scene: Scene,
};

type Theme = Look & {
    id: string,
    // Translation keys.
    name: string,
    about: string,
};

// Cream on black. Its one orange is not a part of the palette, as it has one meaning (see the style of the app).
const identity: Theme = {
    id: 'retrio',
    name: 'THEME_NAME_RETRIO',
    about: 'THEME_IDENTITY_ABOUT',
    palette: { background: '#151412', glow: '#211f1b', text: '#f6efd9', accent: '#f6efd9', shade: '#211f1b' },
    scene: 'plain',
};

const places: Theme[] = [
    {
        id: 'noir-najd',
        name: 'THEME_NAME_NAJD',
        about: 'THEME_NAJD_ABOUT',
        palette: { background: '#140c07', glow: '#43230f', text: '#fbf1e4', accent: '#f0a04b', shade: '#c8602f' },
        scene: 'diriyah',
    },
    {
        id: 'noir-alula',
        name: 'THEME_NAME_ALULA',
        about: 'THEME_ALULA_ABOUT',
        palette: { background: '#0b0a1c', glow: '#2b2150', text: '#f6f0e8', accent: '#f3b67c', shade: '#6a54b5' },
        scene: 'alula',
    },
    {
        id: 'noir-sea',
        name: 'THEME_NAME_SEA',
        about: 'THEME_SEA_ABOUT',
        palette: { background: '#02121c', glow: '#06384a', text: '#eaf8f8', accent: '#7fe3e0', shade: '#12809a' },
        scene: 'reef',
    },
];

export { identity, places };
export type { Look, Theme };
