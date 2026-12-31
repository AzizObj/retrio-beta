// Copyright (C) 2026 The Noir Authors

import { BLACK, WHITE, getContrast, getLuminance, mix, parseColor, toHex, withAlpha, type Rgb } from './colors';

// The colors of a theme, as "#rrggbb". All the other colors of the interface come from these.
type Palette = {
    background: string,
    glow: string,
    text: string,
    accent: string,
    // The middle shade of the picture of the theme.
    shade: string,
};

const DARK_TEXT: Rgb = [16, 16, 18];

const toRgb = (palette: Palette) => Object.fromEntries(
    Object.entries(palette).map(([key, color]) => [key, parseColor(color)])
) as Record<keyof Palette, Rgb>;

// White while it is clear enough, as it looks better on strong colors.
const getReadableText = (background: Rgb) => toHex(getContrast(WHITE, background) >= 3 ? WHITE : DARK_TEXT);

// The colors of the whole interface. Every theme is light text on a dark page.
const createVariables = (palette: Palette): Record<string, string> => {
    const { background, glow, text, accent } = toRgb(palette);
    // A window over a black page still needs an edge.
    const black = getLuminance(background) + getLuminance(glow) === 0;

    return {
        'background-color-primary': toHex(background),
        'background-color-secondary': toHex(glow),
        'foreground-color-primary': toHex(text),
        'foreground-color-secondary': toHex(mix(text, background, 0.2)),
        'surface-background-color': withAlpha(mix(text, accent, 0.15), 0.09),
        'overlay-background-color': withAlpha(mix(background, BLACK, 0.5), 0.5),
        'modal-background-color': black ? '#0b0b0c' : toHex(mix(background, glow, 0.35)),
        'modal-backdrop-color': withAlpha(mix(background, BLACK, 0.5), 0.6),
        'drop-shadow-color': withAlpha(BLACK, 0.5),
        'accent-background-color': toHex(accent),
        'accent-foreground-color': getReadableText(accent),
        'action-background-color': toHex(accent),
        'action-foreground-color': getReadableText(accent),
        'notice-color': 'rgb(246, 199, 0)',
        'filters-color': toHex(accent),
        'success-color': 'rgb(74, 201, 110)',
        'warning-color': 'rgb(226, 156, 52)',
        'danger-color': 'rgb(236, 78, 78)',
    };
};

export { createVariables, toRgb };
export type { Palette };
