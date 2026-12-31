// Copyright (C) 2026 The Noir Authors

import type { Subtitle } from './readSubtitle';

// What is no mark: the fonts of the subtitle, and which others have the same times.
const isOther = (key: string) => key === 'fonts' || key.startsWith('subGroup');

// A value as a text, the same as the core makes of it. An address says nothing about a subtitle, and can hold a key.
const toMark = (value: unknown): string | null => {
    if (Array.isArray(value)) return toMark(value.filter((one) => typeof one !== 'object').join(' | '));
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return null;
    const text = String(value);
    return text.trim() === '' || text.includes('://') ? null : text;
};

// One entry of an answer that did not come through the core. Null when it is no subtitle at all.
const toSubtitle = (entry: unknown, addon: string, place: number): (Subtitle & { url: string }) | null => {
    const { id, lang, url, label, ...others } = (entry ?? {}) as Record<string, unknown>;
    if (typeof lang !== 'string' || typeof url !== 'string') return null;
    const marks = Object.keys(others)
        .filter((key) => !isOther(key))
        .map((key): [string, string | null] => [key, toMark(others[key])])
        .filter((mark): mark is [string, string] => mark[1] !== null);
    const addonSubtitleId = typeof id === 'string' ? id : String(place);
    return { id: `${addon}_${addonSubtitleId}`, addonSubtitleId, lang, url, label: typeof label === 'string' ? label : null, marks: Object.fromEntries(marks) };
};

export default toSubtitle;
