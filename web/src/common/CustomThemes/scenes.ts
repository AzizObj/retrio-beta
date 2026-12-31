// Copyright (C) 2026 The Noir Authors

import { BLACK, WHITE, getLightness, mix, toHex, withAlpha, type Rgb } from './colors';
import { toRgb, type Palette } from './palette';

type Scene = 'plain' | 'diriyah' | 'alula' | 'reef';
type Particles = 'dust' | 'stars' | 'glints';

type Picture = {
    file: string,
    // Where the light comes from, as a share of the screen.
    light: [number, number],
    particles?: Particles,
    // It hides while a page has a big picture on top, as its lines would show through.
    hardLines?: boolean,
};

// Gray pictures, drawn by tools/scenes. The palette of the theme gives them their colors.
const PICTURES: Partial<Record<Scene, Picture>> = {
    diriyah: { file: require('/assets/scenes/diriyah.webp'), light: [0.86, 0.2], particles: 'dust', hardLines: true },
    alula: { file: require('/assets/scenes/alula.webp'), light: [0.7, 0.75], particles: 'stars', hardLines: true },
    reef: { file: require('/assets/scenes/reef.webp'), light: [0.62, 0], particles: 'glints' },
};

const STEPS = 1024;
const GRAIN = 4096;

// The color of every shade of a picture, from its darkest point to its brightest.
const getStops = (palette: Palette): [number, Rgb][] => {
    const { background, glow, accent, shade } = toRgb(palette);
    const middle = mix(glow, shade, 0.16);
    return [
        [0, mix(background, BLACK, 0.5)],
        [0.14, background],
        [0.4, middle],
        [0.7, mix(middle, accent, 0.42)],
        [1, mix(accent, WHITE, 0.2)],
    ];
};

const colorAt = (stops: [number, Rgb][], value: number) => {
    const next = Math.max(1, stops.findIndex(([position]) => position >= value));
    const [[from, fromColor], [to, toColor]] = [stops[next - 1], stops[next]];
    return mix(fromColor, toColor, (value - from) / (to - from));
};

const createRamp = (palette: Palette) => {
    const stops = getStops(palette);
    const ramp = new Uint32Array(STEPS);
    for (let step = 0; step < STEPS; step++) {
        const [red, green, blue] = colorAt(stops, step / (STEPS - 1)).map(Math.round);
        ramp[step] = (255 << 24 | blue << 16 | green << 8 | red) >>> 0;
    }
    return ramp;
};

// A little grain hides the steps of smooth dark skies.
const grain = Int8Array.from({ length: GRAIN }, () => Math.round((Math.random() + Math.random() - 1) * 7));

const loadPicture = async (scene: Scene) => {
    const picture = PICTURES[scene];
    if (picture === undefined) return null;

    const image = new Image();
    image.src = picture.file;
    await image.decode();
    return image;
};

type Shades = {
    width: number,
    height: number,
    data: Uint8ClampedArray,
};

const readShades = (image: HTMLImageElement, width: number): Shades => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(image.naturalWidth, Math.round(width));
    canvas.height = Math.round(canvas.width * image.naturalHeight / image.naturalWidth);
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const data = new Uint8ClampedArray(canvas.width * canvas.height);
    for (let index = 0; index < data.length; index++) data[index] = pixels[index * 4];
    return { width: canvas.width, height: canvas.height, data };
};

const paintScene = (canvas: HTMLCanvasElement, { width, height, data }: Shades, palette: Palette) => {
    const context = canvas.getContext('2d')!;
    const ramp = createRamp(palette);
    const image = new ImageData(width, height);
    const colors = new Uint32Array(image.data.buffer);
    let offset = 0;
    for (let index = 0; index < colors.length; index++) {
        // A new place in the grain for every row, so it does not draw a pattern.
        if (index % width === 0) offset = Math.floor(Math.random() * GRAIN);
        const step = data[index] * 4 + grain[(index + offset) % GRAIN];
        colors[index] = ramp[step < 0 ? 0 : step >= STEPS ? STEPS - 1 : step];
    }
    canvas.width = width;
    canvas.height = height;
    context.putImageData(image, 0, 0);
};

// How far, in lightness, the brightest and the darkest parts of a picture may stand from the page behind the rows.
const PRESENCE = 30;

// The share of the picture to show behind the rows, from 0 to 1, so every picture stands out as much as the others,
// whatever its light and whatever the colors of the theme.
const getCalm = ({ data }: Shades, palette: Palette) => {
    const counts = new Uint32Array(256);
    for (let index = 0; index < data.length; index += 7) counts[data[index]]++;
    const total = Math.ceil(data.length / 7);
    const shadeAt = (share: number) => {
        let seen = 0;
        for (let shade = 0; shade < 256; shade++) {
            seen += counts[shade];
            if (seen >= total * share) return shade / 255;
        }
        return 1;
    };

    const stops = getStops(palette);
    const page = getLightness(toRgb(palette).background);
    const presence = Math.max(...[shadeAt(0.05), shadeAt(0.95)].map((shade) => Math.abs(getLightness(colorAt(stops, shade)) - page)));
    return Math.min(1, PRESENCE / Math.max(presence, 1));
};

// What is under a picture, and all there is for the scenes without one.
const createPageBackground = (palette: Palette, scene: Scene): string => {
    const { background, glow, accent, shade } = toRgb(palette);
    if (scene === 'plain') {
        return `linear-gradient(41deg, ${toHex(background)} 0%, ${toHex(glow)} 100%)`;
    }

    return [
        `radial-gradient(70% 75% at 88% 0%, ${withAlpha(accent, 0.2)} 0%, ${withAlpha(accent, 0)} 100%)`,
        `radial-gradient(75% 70% at 0% 100%, ${withAlpha(shade, 0.2)} 0%, ${withAlpha(shade, 0)} 100%)`,
        `linear-gradient(200deg, ${toHex(glow)} 0%, ${toHex(mix(background, glow, 0.35))} 48%, ${toHex(mix(background, BLACK, 0.2))} 100%)`,
    ].join(', ');
};

// "red, green, blue", as the canvas needs its own transparency.
const getParticleColor = (palette: Palette) => {
    return mix(toRgb(palette).accent, WHITE, 0.45).map(Math.round).join(', ');
};

const getPicture = (scene: Scene) => PICTURES[scene] ?? null;

export { createPageBackground, getCalm, getParticleColor, getPicture, loadPicture, paintScene, readShades };
export type { Particles, Scene, Shades };
