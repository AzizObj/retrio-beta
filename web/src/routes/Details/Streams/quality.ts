// Copyright (C) 2026 The Noir Authors

import readText from './readText';

// The lines of the picture say it exactly. The words come after them: "1080p.UHD.BluRay" and "4K.Remastered.1080p" are
// files of 1080 lines that were made from a 4K disc.
const LINES: [string, RegExp][] = [
    ['4K', /\b(?:2160[pi]|3840 ?[x×] ?\d{4})\b/i],
    ['1440p', /\b(?:1440[pi]|2560 ?[x×] ?\d{4})\b/i],
    ['1080p', /\b(?:1080[pi]|1920 ?[x×] ?\d{3,4})\b/i],
    ['720p', /\b(?:720[pi]|1280 ?[x×] ?\d{3})\b/i],
    ['SD', /\b(?:576|540|480|360|240)[pi]\b/i],
];
// A number alone can also be a size: "720 MB".
const WORDS: [string, RegExp][] = [
    ['4K', /\b(?:4k|uhd|2160(?! ?[kmgt]i?b))\b/i],
    ['1440p', /\b(?:2k|qhd)\b/i],
    ['1080p', /\b(?:fhd|full ?hd|1080(?! ?[kmgt]i?b))\b/i],
    ['720p', /\b720(?! ?[kmgt]i?b)\b/i],
    ['SD', /\bsd\b/i],
];

const find = (text: string | null | undefined) => {
    const plain = readText(text);
    return [...LINES, ...WORDS].find(([, pattern]) => pattern.test(plain))?.[0] ?? null;
};

// Addons only describe it in words. The name is the most reliable place, then the description.
const getQuality = ({ name, description }: Stream) => find(name) ?? find(description);

// From the best to the least.
const QUALITIES = LINES.map(([quality]) => quality);

const getQualities = (streams: Stream[]) => {
    const found = new Set(streams.map(getQuality));
    return QUALITIES.filter((quality) => found.has(quality));
};

export { QUALITIES, getQualities, getQuality };
