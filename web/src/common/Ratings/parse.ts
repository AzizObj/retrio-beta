// Copyright (C) 2026 The Noir Authors

// What MDBList says of a title, kept to the scores that the app shows, in the order that it shows them.
export type Ratings = {
    // Of ten.
    imdb: { rating: string, url: string } | null,
    // The critics of Rotten Tomatoes (the Tomatometer), in percent.
    tomatoes: { percent: number, url: string | null } | null,
    // Letterboxd's own scale: 0.5 to 5 stars.
    letterboxd: { stars: number, url: string } | null,
    // Trakt's members, in percent.
    trakt: { percent: number, url: string } | null,
};

// What MDBList calls the two kinds of title that have scores.
export type Kind = 'movie' | 'show';

// Rotten Tomatoes calls a score fresh from 60%.
export const FRESH = 60;

const IMDB_ID = /^tt\d{5,10}$/;

export const isImdbId = (id: unknown): id is string => typeof id === 'string' && IMDB_ID.test(id);

// The IMDb link of a title, as the add-ons give it: https://imdb.com/title/tt0111161/
export const imdbIdOf = (href: string | undefined) => {
    const id = href?.match(/\/title\/(tt\d+)/)?.[1];
    return isImdbId(id) ? id : null;
};

// The type of a Stremio title, as MDBList asks for it. Channels and TV have no scores.
export const kindOf = (type: string | null | undefined): Kind | null => type === 'movie' ? 'movie' : type === 'series' ? 'show' : null;

// MDBList sometimes sends a number as text, and "" or "N/A" when it has none.
const toNumber = (value: unknown) => {
    const number = typeof value === 'number' ? value : typeof value === 'string' ? parseFloat(value) : NaN;
    return Number.isFinite(number) && number > 0 ? number : null;
};

// MDBList sends the path on the site ("/m/the_odyssey_2026"). Only a page of that site is opened, never one of another.
const toUrl = (value: unknown, site: string) => {
    if (typeof value !== 'string' || value.length === 0) return null;
    try {
        const url = new URL(value, site);
        const host = new URL(site).hostname.replace(/^www\./, '');
        return url.protocol === 'https:' && (url.hostname === host || url.hostname.endsWith(`.${host}`)) ? url.href : null;
    } catch {
        return null;
    }
};

const findSource = (ratings: unknown[], name: string) => ratings.find((rating): rating is Record<string, unknown> => (
    typeof rating === 'object' && rating !== null && (rating as Record<string, unknown>).source === name
)) ?? null;

const toPercent = (rating: Record<string, unknown> | null) => {
    const percent = toNumber(rating?.value) ?? toNumber(rating?.score);
    return percent !== null && percent <= 100 ? Math.round(percent) : null;
};

const toImdb = (rating: Record<string, unknown> | null, imdbId: string) => {
    const value = toNumber(rating?.value);
    return value === null || value > 10 ? null : { rating: value.toFixed(1), url: `https://www.imdb.com/title/${imdbId}/` };
};

const toTomatoes = (rating: Record<string, unknown> | null) => {
    const percent = toPercent(rating);
    return percent === null ? null : { percent, url: toUrl(rating?.url, 'https://www.rottentomatoes.com') };
};

const toLetterboxd = (rating: Record<string, unknown> | null, imdbId: string) => {
    const value = toNumber(rating?.value);
    const score = toNumber(rating?.score);
    const stars = value !== null && value <= 5 ? value : score !== null && score <= 100 ? score / 20 : null;
    // Letterboxd opens a film by its IMDb number.
    return stars === null ? null : {
        stars: Math.round(stars * 10) / 10,
        url: toUrl(rating?.url, 'https://letterboxd.com') ?? `https://letterboxd.com/imdb/${imdbId}/`,
    };
};

// Trakt finds a title by its IMDb number.
const toTrakt = (rating: Record<string, unknown> | null, imdbId: string) => {
    const percent = toPercent(rating);
    return percent === null ? null : { percent, url: `https://trakt.tv/search/imdb/${imdbId}` };
};

export const parseRatings = (response: unknown, imdbId: string): Ratings => {
    const ratings = typeof response === 'object' && response !== null && Array.isArray((response as Record<string, unknown>).ratings) ?
        (response as Record<string, unknown[]>).ratings
        :
        [];
    return {
        imdb: toImdb(findSource(ratings, 'imdb'), imdbId),
        tomatoes: toTomatoes(findSource(ratings, 'tomatoes')),
        letterboxd: toLetterboxd(findSource(ratings, 'letterboxd'), imdbId),
        trakt: toTrakt(findSource(ratings, 'trakt'), imdbId),
    };
};

export const hasRatings = (ratings: Ratings) => Object.values(ratings).some((rating) => rating !== null);
