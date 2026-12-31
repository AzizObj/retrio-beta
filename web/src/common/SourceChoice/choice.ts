// Copyright (C) 2026 The Noir Authors

import { room } from '../People/room';

// How the one play button chooses a source for a title that nobody has started yet.
export const ORDERS = ['quality', 'ready', 'addons'] as const;
export const QUALITY_LIMITS = ['1440p', '1080p', '720p'] as const;
// In gigabytes.
export const SIZE_LIMITS = [5, 10, 20, 40, 80] as const;

export type SourceChoice = {
    // The best quality, or what starts at once, or the order that the person gave the add-ons.
    order: typeof ORDERS[number],
    // Null for no limit.
    quality: typeof QUALITY_LIMITS[number] | null,
    size: typeof SIZE_LIMITS[number] | null,
};

const STORAGE_KEY = 'source-choice';
// Most people pay for a service that holds nearly every file, so the quality comes before what is ready.
const DEFAULT: SourceChoice = { order: 'quality', quality: null, size: null };
const listeners = new Set<() => void>();

const pick = <T>(allowed: readonly T[], value: unknown): T | null => allowed.find((one) => one === value) ?? null;

// Anything else that is stored is left out.
export const cleanChoice = (stored: unknown): SourceChoice => {
    const { order, quality, size } = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<string, unknown>;
    return {
        order: pick(ORDERS, order) ?? DEFAULT.order,
        quality: pick(QUALITY_LIMITS, quality),
        size: pick(SIZE_LIMITS, size),
    };
};

const read = () => {
    try {
        return cleanChoice(JSON.parse(room.getItem(STORAGE_KEY) ?? 'null'));
    } catch {
        return DEFAULT;
    }
};

let choice = read();

export const getSourceChoice = () => choice;

export const subscribeToSourceChoice = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

// Saves first, so a full storage throws and the screen never shows a choice that would be lost.
export const setSourceChoice = (change: Partial<SourceChoice>) => {
    const next = cleanChoice({ ...choice, ...change });
    room.setItem(STORAGE_KEY, JSON.stringify(next));
    choice = next;
    listeners.forEach((listener) => listener());
};
