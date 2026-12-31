// Copyright (C) 2026 The Noir Authors

import type { Frame } from '../ProfilePicture';

const MOST = 4;

// Where the middle of the picture is, away from the middle of the square, in sides of the square. With a zoom of 1 the
// picture just fills the square.
type Place = { x: number, y: number, zoom: number };

type Size = { width: number, height: number };

const START: Place = { x: 0, y: 0, zoom: 1 };

const clamp = (value: number, least: number, most: number) => Math.min(Math.max(value, least), most);

// How many sides of the square the picture is wide and high.
const getSides = ({ width, height }: Size) => {
    const short = Math.min(width, height);
    return { width: width / short, height: height / short };
};

// The picture always fills the square.
const keepInside = ({ x, y, zoom }: Place, size: Size): Place => {
    const sides = getSides(size);
    const nextZoom = clamp(zoom, 1, MOST);
    const [farX, farY] = [(sides.width * nextZoom - 1) / 2, (sides.height * nextZoom - 1) / 2];
    // The "+ 0" makes a plain zero of a minus zero.
    return { x: clamp(x, -farX, farX) + 0, y: clamp(y, -farY, farY) + 0, zoom: nextZoom };
};

// What is in the middle of the square stays there.
const zoomTo = ({ x, y, zoom }: Place, nextZoom: number, size: Size) => {
    const next = clamp(nextZoom, 1, MOST);
    return keepInside({ x: x * next / zoom, y: y * next / zoom, zoom: next }, size);
};

// The part of the picture that is in the square, in pixels of the picture.
const getCut = ({ x, y, zoom }: Place, { width, height }: Size) => {
    const side = Math.min(width, height) / zoom;
    return { x: width / 2 - x * side - side / 2, y: height / 2 - y * side - side / 2, side };
};

// The whole picture around a square that goes from 0 to 1.
const getFrame = ({ x, y, zoom }: Place, size: Size): Frame => {
    const sides = getSides(size);
    const [width, height] = [sides.width * zoom, sides.height * zoom];
    return { x: 0.5 + x - width / 2, y: 0.5 + y - height / 2, width, height };
};

// A picture that can be seen through gets a color behind it: a light one under a dark picture, and a dark one under a
// light picture. Nothing for a picture without holes.
const getBacking = (pixels: ArrayLike<number>): 'light' | 'dark' | null => {
    let [seen, light, holes] = [0, 0, false];
    for (let index = 0; index < pixels.length; index += 4) {
        const alpha = pixels[index + 3] / 255;
        if (alpha < 0.98) holes = true;
        seen += alpha;
        light += alpha * (0.2126 * pixels[index] + 0.7152 * pixels[index + 1] + 0.0722 * pixels[index + 2]) / 255;
    }
    if (!holes) return null;
    return seen > 0 && light / seen >= 0.5 ? 'dark' : 'light';
};

export type { Place, Size };
export { MOST, START, getBacking, getCut, getFrame, getSides, keepInside, zoomTo };
