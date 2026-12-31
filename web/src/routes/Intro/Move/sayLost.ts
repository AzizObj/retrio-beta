// Copyright (C) 2026 The Noir Authors

import type { Lost } from 'stremio/common/Moving';

type Say = (key: string, words: object) => string;

// Null when nothing is missing.
const sayLost = (t: Say, language: string, { titles, addons, marks }: Lost): string | null => {
    const parts: [string, number][] = [['MOVE_LOST_TITLES', titles], ['MOVE_LOST_ADDONS', addons], ['MOVE_LOST_MARKS', marks]];
    const all = parts.filter(([, number]) => number > 0).map(([key, number]) => t(key, { number }));
    return all.length === 0 ? null : new Intl.ListFormat(language, { type: 'conjunction' }).format(all);
};

export default sayLost;
