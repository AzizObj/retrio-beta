// Copyright (C) 2017-2026 Smart code 203358507

import type { TFunction } from 'i18next';

export const DATE_FORMAT: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' };

export const parseDate = (value: string | Date | null | undefined): Date | null => {
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value;
    }

    if (typeof value !== 'string' || value.length === 0) {
        return null;
    }

    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
};

// Lists write a day without an hour as midnight in London, and it is that day everywhere. West of there it would be the one before.
const isWholeDay = (date: Date): boolean => date.getTime() % (24 * 60 * 60 * 1000) === 0;

export const getReleaseYear = (value: string | Date | null | undefined): number | null => {
    const date = parseDate(value);
    return date === null ? null : isWholeDay(date) ? date.getUTCFullYear() : date.getFullYear();
};

// Every language writes its dates and numbers with the digits 0 to 9, in the calendar of the release dates.
export const withPlainDigits = (language: string): string => `${language}-u-ca-gregory-nu-latn`;

export const formatDate = (value: string | Date | null | undefined, language: string, options: Intl.DateTimeFormatOptions = DATE_FORMAT): string | null => {
    const date = parseDate(value);
    if (date === null) return null;
    return date.toLocaleDateString(withPlainDigits(language), isWholeDay(date) ? { ...options, timeZone: 'UTC' } : options);
};

// Keeps the minus sign before the number, and "2 GB" in its order, also in a line that goes from right to left.
export const inOnePiece = (value: number | string): string => `\u2066${value}\u2069`;

// "2008–2013", read in the direction of the page: the first year stands on the right in Arabic. A plain hyphen would
// make one number of the two and turn them around there. An add-on that does not say the years may know the day.
export const formatYears = (releaseInfo: string | null | undefined, released?: string | Date | null): string | null => {
    const years = releaseInfo || getReleaseYear(released);
    return years ? String(years).replace(/(\d)\s*[-–—]\s*/, '$1–') : null;
};

// Some lists end the words of a title with an address of their own: "… More on Letterboxd: https://…". One in the middle of a
// sentence belongs to it. Null when nothing is left.
const LAST_ADDRESS = /\s*(?:\b(?:read more|see more|find out more|more info|more)\b(?: (?:here|on|at|in|about)\b[^.!?:\n]{0,40})?:?[^\S\n]*)?(?:https?:\/\/\S+[^\S\n]*)+$/gim;

export const withoutAddresses = (text: string | null | undefined): string | null => {
    return text?.replace(LAST_ADDRESS, '').trim() || null;
};

// For the places where a word has to fit whole, since a word is never broken in two.
export const lettersOfLongestWord = (text: string): number => Math.max(...text.split(/\s+/).map((word) => word.length));

// A name keeps its own direction beside words of the other one: the dots of "Cat's in the Bag..." stay at its end.
export const asName = (name: string): string => `\u2068${name}\u2069`;

// The numbers of an Arabic or a Persian keyboard as 0-9.
export const toPlainDigits = (text: string): string => text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 15));

// "1h 42min", "24 min" or "24" in milliseconds. 0 when it says nothing.
export const parseRuntime = (value: string | null | undefined): number => {
    const [, hours = '0', minutes = '0'] = /^\s*(?:(\d+)\s*h\D*)?(?:(\d+)\s*(?:m|$))?/i.exec(value ?? '') ?? [];
    return (Number(hours) * 60 + Number(minutes)) * 60000;
};

// The same length, with the units of the language. The addons always write it in English.
const toHours = (minutes: number): string => {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return [hours > 0 ? `${hours}h` : null, rest > 0 || hours === 0 ? `${rest}min` : null].filter(Boolean).join(' ');
};

export const formatRuntime = (value: string | null | undefined, t: TFunction): string | null => {
    return value
        // Most addons tell the length of a film in minutes alone.
        ?.replace(/^\s*(\d+)\s*m[a-z]*\.?\s*$/i, (_text, minutes) => toHours(Number(minutes)))
        .replace(/(\d+)\s*h[a-z]*/i, (_text, hours) => t('RUNTIME_HOURS', { hours, count: Number(hours) }))
        .replace(/(\d+)\s*m[a-z]*/i, (_text, minutes) => t('RUNTIME_MINUTES', { minutes, count: Number(minutes) })) ?? null;
};

// "2 seasons". The specials are season 0 and don't count.
export const formatSeasons = (videos: Pick<Video, 'season'>[] | null | undefined, t: TFunction): string | null => {
    const seasons = new Set((videos ?? []).map(({ season }) => season).filter((season) => typeof season === 'number' && season > 0));
    return seasons.size > 0 ? t('DETAILS_SEASONS_COUNT', { count: seasons.size }) : null;
};

export const formatTimeLeft = (minutes: number, t: TFunction): string => {
    if (minutes < 60) return t('CONTINUE_WATCHING_TIME_LEFT', { minutes, count: minutes });
    return t('WATCH_TIME_LEFT', { time: formatRuntime(toHours(minutes), t) });
};

// For the places that have no room for the whole words.
export const formatShortTimeLeft = (minutes: number, t: TFunction): string => {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return t(hours === 0 ? 'SHORT_MINUTES_LEFT' : rest === 0 ? 'SHORT_HOURS_LEFT' : 'SHORT_TIME_LEFT', { hours, minutes: rest });
};

export const hidesSpoiler = ({ season, episode, watched }: Pick<Video, 'season' | 'episode' | 'watched'>, hideSpoilers: boolean): boolean => {
    return hideSpoilers && typeof season === 'number' && typeof episode === 'number' && !watched;
};

// The same in every language, because it is saved with the place in the episode.
export const getEpisodeLabel = ({ season, episode }: Pick<Video, 'season' | 'episode'>): string | null => {
    return typeof season === 'number' && typeof episode === 'number' ?
        `S${season} E${episode}`
        :
        null;
};

// What a person reads: "S1 E4" in the language of the app.
export const translateEpisodeLabel = (label: string | null, t: TFunction, name = 'EPISODE_SHORT'): string | null => {
    return label?.replace(/^S(\d+) E(\d+)$/, (_text, season, episode) => t(name, { season, episode })) ?? null;
};

export const formatEpisode = (video: Pick<Video, 'season' | 'episode'>, t: TFunction, name?: string): string | null => translateEpisodeLabel(getEpisodeLabel(video), t, name);

// What the add-ons write for an episode while nobody knows its name: nothing, "TBA", or only its number.
const isNameless = ({ title, episode }: Pick<Video, 'episode' | 'title'>): boolean => {
    const name = title?.trim() ?? '';
    const number = /^episode\s*#?(?:\d+\.)?(\d+)$/i.exec(name)?.[1];
    return name === '' || /^tb[acd]$/i.test(name) || number !== undefined && Number(number) === episode;
};

// The own name of an episode, null when it has none.
export const getOwnEpisodeName = (video: Pick<Video, 'episode' | 'title'>): string | null => (
    video.title && (typeof video.episode !== 'number' || !isNameless(video)) ? video.title : null
);

// Every episode is called something: by its number in the language of the app when it has no name.
export const getEpisodeName = (video: Pick<Video, 'id' | 'episode' | 'title'>, t: TFunction): string => (
    getOwnEpisodeName(video) ?? (typeof video.episode === 'number' ? t('CALENDAR_EPISODE', { episode: video.episode }) : video.id)
);

// The number and the name of an episode. A name with no number is alone, and stays as it is: whoever shows it compares it with
// the name of the film, which it often is.
export const getEpisodeParts = (video: Pick<Video, 'season' | 'episode' | 'title'>, t: TFunction): string[] => {
    const label = formatEpisode(video, t);
    const name = getOwnEpisodeName(video);
    return label !== null && name !== null ? [label, name] : [label ?? video.title ?? ''].filter(Boolean);
};

// "S2 E1 · Seven Thirty-Seven"
export const joinEpisodeParts = ([first, ...rest]: string[]): string => [first, ...rest.map(asName)].join(' · ');

export const formatEpisodeLine = (video: Pick<Video, 'season' | 'episode' | 'title'>, t: TFunction): string => joinEpisodeParts(getEpisodeParts(video, t));

const KILOBYTE = 1024;
const MEGABYTE = 1024 ** 2;
const GIGABYTE = 1024 ** 3;

const writeSize = (size: number): string => {
    if (size >= GIGABYTE) return `${(size / GIGABYTE).toFixed(1)} GB`;
    return size >= MEGABYTE ? `${Math.round(size / MEGABYTE)} MB` : `${Math.round(size / KILOBYTE)} KB`;
};

export const formatSize = (size: number): string => inOnePiece(writeSize(size));

// "3.5 of 5.6 GB": the unit is said once when it is the same, and nothing has none.
export const formatSizes = (done: number, total: number, t: TFunction): string => {
    const [first, last] = [writeSize(done), writeSize(total)];
    const start = done === 0 || first.slice(-2) === last.slice(-2) ? first.slice(0, -3) : first;
    return t('DOWNLOADS_SIZES', { done: inOnePiece(start), total: inOnePiece(last) });
};
