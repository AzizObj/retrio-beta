// Copyright (C) 2026 The Noir Authors

import { getEngine } from '../Films/engine';
import { inTurns } from './inTurns';

// What the films of this app say about the titles of another one. Every answer is only a help: without it a title comes
// along as it was there.
type Kind = 'movie' | 'series';
export type Name = { name: string | null, poster: string | null };
export type Episode = { id: string, season: number, episode: number, released: number };

export type Films = {
    // The number at IMDb of a number at TMDB. This app and most add-ons know a title by that one.
    toImdb: (kind: Kind, number: string) => Promise<string | null>,
    getNames: (kind: Kind, ids: string[]) => Promise<Map<string, Name>>,
    // In the order in which they are watched. Null when nobody knows them.
    getEpisodes: (id: string) => Promise<Episode[] | null>,
};

// The engine takes no more names at once.
const MOST_NAMES = 60;
// For all the questions of one kind together: nobody waits longer, and a slow one must not take the time of the others.
const PATIENCE = 20 * 1000;

const toText = (value: unknown) => typeof value === 'string' && value !== '' ? value : null;

const ask = async (path: string, signal: AbortSignal): Promise<Record<string, unknown> | null> => {
    const engine = getEngine();
    if (engine === null || !engine.ready || signal.aborted) return null;
    try {
        const response = await fetch(new URL(`/films/en/${path}.json`, engine.base).href, { signal });
        return response.ok ? await response.json() : null;
    } catch {
        return null;
    }
};

const toEpisode = (video: Record<string, unknown> | null): Episode => ({
    id: toText(video?.id) ?? '',
    season: Number(video?.season),
    episode: Number(video?.episode),
    released: Date.parse(toText(video?.released) ?? ''),
});

// The time runs from the first question.
const beginLater = (away: AbortSignal) => {
    let signal: AbortSignal | null = null;
    return () => signal ??= AbortSignal.any([away, AbortSignal.timeout(PATIENCE)]);
};

const askAll = (forNumbers: () => AbortSignal, forNames: () => AbortSignal, forEpisodes: () => AbortSignal): Films => ({
    toImdb: async (kind, number) => toText((await ask(`number/${kind}/${number}`, forNumbers()))?.id),
    getNames: async (kind, ids) => {
        const parts = Array.from({ length: Math.ceil(ids.length / MOST_NAMES) }, (_part, index) => ids.slice(index * MOST_NAMES, (index + 1) * MOST_NAMES));
        const answers = await inTurns(parts, (part) => ask(`names/${kind}/${part.join(',')}`, forNames()));
        const [names, posters] = ['names', 'posters'].map((key) => Object.assign({}, ...answers.map((answer) => answer?.[key])));
        return new Map(ids.map((id) => [id, { name: toText(names[id]), poster: toText(posters[id]) }]));
    },
    getEpisodes: async (id) => {
        const videos = ((await ask(`meta/series/${id}`, forEpisodes()))?.meta as { videos?: unknown } | undefined)?.videos;
        if (!Array.isArray(videos)) return null;
        return videos.map(toEpisode)
            .filter(({ id, season, episode }) => id !== '' && Number.isInteger(season) && Number.isInteger(episode))
            .sort((one, other) => one.season - other.season || one.episode - other.episode);
    },
});

export const askFilms = (away: AbortSignal): Films => askAll(beginLater(away), beginLater(away), beginLater(away));
