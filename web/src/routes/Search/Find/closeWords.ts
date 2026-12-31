// Copyright (C) 2026 The Noir Authors

const FARTHEST = 2;
// In a short word two letters are most of it.
const SHORT = 4;

// How many letters to add, take out or change to get from one word to the other. Two letters that changed places count
// as one.
export const distance = (from: string, to: string): number => {
    const rows = Array.from({ length: from.length + 1 }, (_, i) => [i, ...Array<number>(to.length).fill(0)]);
    rows[0] = Array.from({ length: to.length + 1 }, (_, j) => j);
    for (let i = 1; i <= from.length; i++) {
        for (let j = 1; j <= to.length; j++) {
            const change = from[i - 1] === to[j - 1] ? 0 : 1;
            rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + change);
            if (i > 1 && j > 1 && from[i - 1] === to[j - 2] && from[i - 2] === to[j - 1]) {
                rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
            }
        }
    }
    return rows[from.length][to.length];
};

// The words that the person may have meant, the closest first.
const closeWords = (word: string, words: string[]): string[] => {
    const typed = word.trim().toLocaleLowerCase();
    const farthest = typed.length <= SHORT ? 1 : FARTHEST;
    const known = new Set([typed]);
    const close: { word: string, away: number }[] = [];
    for (const candidate of words) {
        const written = candidate.trim().toLocaleLowerCase();
        if (known.has(written) || Math.abs(written.length - typed.length) > farthest) continue;
        known.add(written);
        const away = distance(typed, written);
        if (away <= farthest) close.push({ word: candidate, away });
    }
    return close.sort((a, b) => a.away - b.away).map(({ word }) => word);
};

export default closeWords;
