// Copyright (C) 2026 The Noir Authors

// The servers of the pictures that a library or an add-on from before has the addresses of. Nobody is asked there any more: TMDB
// has the same titles, and an add-on without a logo has a tile of its own.
const OLD = /^https?:\/\/(([\w-]+\.)*metahub\.space|(www\.)?strem\.io|(www\.)?stremio\.com)\//i;

export const withoutOldPicture = <T extends string | null | undefined>(url: T): T | null =>
    typeof url === 'string' && OLD.test(url) ? null : url;
