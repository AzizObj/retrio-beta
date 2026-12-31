// Copyright (C) 2026 The Noir Authors

// The results come while the person types, so the core remembers the start of each word too. A word that is only the
// start of a newer one is not a search.
const lastSearches = (items: SearchHistoryItem[]): SearchHistoryItem[] => {
    return items.filter(({ query }, index) => {
        const start = query.toLocaleLowerCase();
        return !items.some((other, otherIndex) => otherIndex < index && other.query.toLocaleLowerCase().startsWith(start));
    });
};

export default lastSearches;
