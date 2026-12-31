// Copyright (C) 2026 The Noir Authors

import { readRelease } from 'stremio/common/releases';
import { getQuality } from './quality';
import readText from './readText';

// Add-ons have no field for these. They write them in the name and in the description, each in its own way, so every
// fact is null when it could not be read: a guess here would choose a wrong source without anybody noticing.
type SourceFacts = {
    quality: string | null,
    // In bytes.
    size: number | null,
    // The same as the add-on wrote it: "2.84 GB". Every add-on counts its own way, and one page must not say two sizes.
    writtenSize: string | null,
    // It starts at once (a paid service already holds the file), or it has to be fetched first.
    ready: boolean | null,
    // What it was made from, in the words people know: "BluRay", "WEB-DL".
    release: string | null,
    // A computer made it larger. It is not the quality it is called by.
    upscaled: boolean,
};

const UNITS: Record<string, number> = { k: 1024, m: 1024 ** 2, g: 1024 ** 3, t: 1024 ** 4 };
// "70.82 GB", "1,4 GiB", "1,234 MB", "850MB", and never a speed. Of two with a line between them ("3.2 GB / 98 GB") the
// first is the file, and the second is the folder it lies in.
const SIZE = /(\d+(?:[.,]\d+)*)\s*([kmgt])i?b\b(?!\s*\/\s*s\b|ps)(\s*[/|]\D{0,4}\d+(?:[.,]\d+)*\s*[kmgt]i?b\b(?!\s*\/\s*s\b|ps))?/gi;
// "Instant" alone is also in the names of films, and the lightning also stands before a speed.
const READY = /⚡(?!\ufe0f?\s*\d+(?:[.,]\d+)?\s*[kmg]i?b(?:ps|it|\s*\/))|\bcached\b|[([]\s*instant\b|\[(?:rd|tb|ad|pm|dl|ed|oc|pk)\+\]/i;
const NOT_READY = /⏳|⬇|\b(?:un|non?[ -]?|not )cached\b|\bnot ready\b|\[(?:rd|tb|ad|pm|dl|ed|oc|pk)\s+download\]/i;
const UPSCALED = /\bup-?scaled?\b|\bai[ ._-]?(?:enhanced|upscale)/i;

// "1,4" is one and a bit, and "1,234" is a thousand.
const readNumber = (amount: string) => /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(amount) ? amount.replace(/,/g, '') : amount.replace(',', '.');

const readSize = (stream: Stream, words: string): Pick<SourceFacts, 'size' | 'writtenSize'> => {
    const written = Array.from(words.matchAll(SIZE))
        .map(([, amount, unit]) => {
            const number = readNumber(amount);
            return { bytes: Number(number) * UNITS[unit.toLowerCase()], text: `${number} ${unit.toUpperCase()}B` };
        })
        .filter(({ bytes }) => Number.isFinite(bytes) && bytes > 0);
    const told = stream.behaviorHints?.videoSize;
    if (typeof told === 'number' && Number.isFinite(told) && told > 0) {
        // The one that says the same. Some add-ons count a thousand where others count 1024.
        const same = written.find(({ bytes }) => Math.abs(bytes / told - 1) < 0.1);
        return { size: told, writtenSize: same?.text ?? null };
    }
    // The largest is the file: the rest are its parts, like the sound.
    const largest = written.reduce<typeof written[number] | null>((best, one) => best === null || one.bytes > best.bytes ? one : best, null);
    return { size: largest?.bytes ?? null, writtenSize: largest?.text ?? null };
};

const readReady = (words: string): boolean | null => {
    // An add-on that marks both writes the one that waits more plainly.
    if (NOT_READY.test(words)) return false;
    return READY.test(words) ? true : null;
};

const readSource = (stream: Stream): SourceFacts => {
    const words = readText(`${stream.name ?? ''}\n${stream.description ?? ''}`);
    const all = `${words}\n${stream.behaviorHints?.filename ?? ''}`;
    return {
        quality: getQuality(stream),
        ...readSize(stream, words),
        ready: readReady(words),
        release: readRelease(all),
        upscaled: UPSCALED.test(all),
    };
};

export type { SourceFacts };
export default readSource;
