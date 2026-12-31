// Copyright (C) 2026 The Noir Authors

type Rgb = [number, number, number];

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

// Accepts "#rgb", "#rrggbb" and "rgb(...)" with commas or spaces. The alpha is ignored.
const parseColor = (value: string): Rgb | null => {
    const text = value.trim();
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)?.[1];
    if (hex !== undefined) {
        const full = hex.length === 3 ? Array.from(hex, (digit) => digit + digit).join('') : hex;
        return [0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16)) as Rgb;
    }

    const channels = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(text);
    return channels !== null ? channels.slice(1, 4).map((channel) => Math.min(255, Number(channel))) as Rgb : null;
};

const toHex = (color: Rgb) => '#' + color.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('');

const withAlpha = (color: Rgb, alpha: number) => `rgba(${color.map(Math.round).join(', ')}, ${alpha})`;

// 0 gives the first color, 1 gives the second.
const mix = (from: Rgb, to: Rgb, amount: number) => from.map((channel, index) => channel + (to[index] - channel) * amount) as Rgb;

// Relative luminance and contrast ratio, as WCAG defines them.
const getLuminance = (color: Rgb) => {
    const [red, green, blue] = color.map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const getContrast = (a: Rgb, b: Rgb) => {
    const [dark, light] = [getLuminance(a), getLuminance(b)].sort((x, y) => x - y);
    return (light + 0.05) / (dark + 0.05);
};

// Lightness as the eye sees it (CIE L*), from 0 to 100: the same step looks the same on dark and light colors.
const getLightness = (color: Rgb) => {
    const luminance = getLuminance(color);
    return luminance > 0.008856 ? 116 * Math.cbrt(luminance) - 16 : 903.3 * luminance;
};

export { BLACK, WHITE, getContrast, getLightness, getLuminance, mix, parseColor, toHex, withAlpha };
export type { Rgb };
