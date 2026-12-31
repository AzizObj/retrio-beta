// Copyright (C) 2026 The Noir Authors

import { getBacking, getCut, MOST, type Place, type Size } from './place';

const SAVED = 640;
const SMALL = 320;
const SAMPLE = 64;
const BACKING = { light: '#F6EFD9', dark: '#151412' };

type LoadedPicture = Size & {
    url: string,
    // It may look soft.
    small: boolean,
    backing: string | null,
    source: HTMLCanvasElement,
    release: () => void,
};

const draw = (image: CanvasImageSource, width: number, height: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(Math.round(width), 1);
    canvas.height = Math.max(Math.round(height), 1);
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('Canvas is not available');

    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, context };
};

const toUrl = (canvas: HTMLCanvasElement) => new Promise<string>((resolve, reject) => {
    canvas.toBlob((blob) => blob !== null ? resolve(URL.createObjectURL(blob)) : reject(new Error('The picture is empty')), 'image/webp', 0.95);
});

// The picture of a file, no larger than the largest zoom needs. So a photo of a good camera moves as lightly as any other.
const loadPicture = async (file: File): Promise<LoadedPicture> => {
    const bitmap = await createImageBitmap(file);
    const short = Math.min(bitmap.width, bitmap.height);
    const scale = Math.min(1, SAVED * MOST / short);
    const { canvas } = draw(bitmap, bitmap.width * scale, bitmap.height * scale);
    bitmap.close();

    const backing = getBacking(draw(canvas, SAMPLE, SAMPLE).context.getImageData(0, 0, SAMPLE, SAMPLE).data);
    const url = await toUrl(canvas);

    return {
        url,
        width: canvas.width,
        height: canvas.height,
        small: short < SMALL,
        backing: backing !== null ? BACKING[backing] : null,
        source: canvas,
        release: () => URL.revokeObjectURL(url),
    };
};

// What is in the square, as one small picture that can be kept.
const cutPicture = ({ source, width, height, backing }: LoadedPicture, place: Place) => {
    const { x, y, side } = getCut(place, { width, height });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.max(Math.min(SAVED, Math.round(side)), 1);
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('Canvas is not available');

    if (backing !== null) {
        context.fillStyle = backing;
        context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, x, y, side, side, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.92);
};

export type { LoadedPicture };
export { cutPicture, loadPicture };
