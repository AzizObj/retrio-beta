// Copyright (C) 2026 The Noir Authors

// TMDB makes every size of a picture from the same file, so a larger one shows the same thing. The light one is asked for first.
// Others keep another picture under the address of the large one, so theirs stay as they are.
const TMDB = /^(https:\/\/image\.tmdb\.org\/t\/p\/)(w1280|w500)(\/[^/]+)$/;
const SHARPER: Record<string, string> = { w1280: 'original', w500: 'w780' };

// The address of the same picture with more points. Null when none is known.
export const getSharper = (url: string | null | undefined): string | null => {
    const parts = TMDB.exec(url ?? '');
    return parts !== null ? `${parts[1]}${SHARPER[parts[2]]}${parts[3]}` : null;
};
