// Copyright (C) 2026 The Noir Authors

import { identity, places, type Look, type Theme } from './builtInThemes';
import { getLook, selectTheme, setOled } from './customThemes';
import type { Palette } from './palette';
import { createPageBackground, getCalm, getParticleColor, getPicture, loadPicture, paintScene, readShades, type Particles, type Scene, type Shades } from './scenes';
import translations from './translations';
import useCenteredPage from './useCenteredPage';
import useCustomThemes from './useCustomThemes';

export {
    createPageBackground,
    getCalm,
    getLook,
    getParticleColor,
    getPicture,
    identity,
    loadPicture,
    paintScene,
    places,
    readShades,
    selectTheme,
    setOled,
    translations,
    useCenteredPage,
    useCustomThemes,
};
export type { Look, Palette, Particles, Scene, Shades, Theme };
