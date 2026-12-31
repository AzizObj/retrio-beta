// Copyright (C) 2026 The Noir Authors

import { serves, type ServingAddon } from 'stremio/common/addonMeta';
import getAddonUrl from 'stremio/common/addonUrl';
import * as languages from 'stremio/common/languages';
import { rankSubtitles, toSubtitle, type Film, type Subtitle } from 'stremio/common/Subtitles';
import { addDownload, getDownloadsAccount, type DownloadedFilm, type DownloadSource, type Wish } from './engine';

type Title = { id: string, type: string, name: string, poster?: string | null, background?: string | null, logo?: string | null };
type Episode = { id?: string | null, season?: number | null, episode?: number | null };

type Props = {
    film: DownloadedFilm,
    source: DownloadSource,
    addons: ServingAddon[],
    // Those that the person reads.
    subtitleLanguages: (string | null)[],
};

const TIMEOUT = 10 * 1000;
// There can be a hundred of them, and nobody tries more than a few.
const MOST_SUBTITLES = 4;

export const toFilm = ({ id, type, name, poster, background, logo }: Title, video?: Episode | null): DownloadedFilm => ({
    id,
    type,
    name,
    poster: poster ?? null,
    background: background ?? null,
    logo: logo ?? null,
    videoId: video?.id ?? null,
    season: video?.season ?? null,
    episode: video?.episode ?? null,
});

const isWebLink = (link: unknown): link is string => typeof link === 'string' && /^https?:\/\//i.test(link);

// The link that the engine can bring the film from. Null for a torrent, for a list of parts, and for a server that wants
// more than its link.
export const getDownloadLink = ({ url, behaviorHints }: Stream): string | null => {
    if (!isWebLink(url) || behaviorHints?.proxyHeaders) return null;
    try {
        const { hostname, pathname } = new URL(url);
        const isHere = hostname === '127.0.0.1' || hostname === 'localhost';
        return isHere || /\.(?:m3u8?|mpd)$/i.test(pathname) ? null : url;
    } catch {
        return null;
    }
};

export const canDownload = (stream: Stream): boolean => getDownloadLink(stream) !== null;

const ask = async (url: string | null): Promise<Record<string, unknown>> => {
    if (url === null) return {};
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
        const answer = response.ok ? await response.json() : null;
        return typeof answer === 'object' && answer !== null ? answer : {};
    } catch {
        return {};
    }
};

// Everything that an add-on says about the title. Without an answer, what the page showed of a film. The marks of a series hang on
// its whole list of episodes, and playing it with a part of the list would lose them.
const askForMeta = async ({ id, type, name, poster, background, logo, videoId }: DownloadedFilm, addons: ServingAddon[]): Promise<object> => {
    for (const addon of addons) {
        if (!serves(addon, 'meta', type, id)) continue;
        const { meta } = await ask(getAddonUrl(addon.transportUrl, 'meta', type, id));
        const answer = meta as { id?: unknown, type?: unknown } | null | undefined;
        if (answer?.id === id && answer.type === type) return answer;
    }
    if (videoId !== null && videoId !== id) throw new Error('No list of episodes');
    return { id, type, name, poster, background, logo, videos: [], behaviorHints: { defaultVideoId: id, hasScheduledVideos: false } };
};

// The subtitles in the languages of the person, the best few of each.
export const chooseSubtitles = (found: Subtitle[], wanted: (string | null)[], film: Film = { names: [] }): Wish['subtitles'] => {
    const codes = Array.from(new Set(wanted.filter((code): code is string => code !== null).map(languages.toCode)));
    const usable = found.filter(({ url }) => isWebLink(url));
    const options = { film, installed: usable.map(({ id }) => id), everything: usable };
    return codes.flatMap((code) => {
        const same = usable.filter(({ lang }) => languages.toCode(lang) === code || languages.toCode(lang.toLowerCase()) === code);
        const ranked = rankSubtitles(same, options).filter(({ facts }) => !facts.tool);
        const good = ranked.filter(({ isGood }) => isGood);
        return (good.length > 0 ? good : ranked)
            .slice(0, MOST_SUBTITLES)
            .map(({ track: { url, label }, facts: { title } }) => ({ lang: code, label: label || title || '', link: url as string }));
    });
};

const askForSubtitles = async ({ type, videoId }: DownloadSource, addons: ServingAddon[]): Promise<Subtitle[]> => {
    const answers = await Promise.all(addons
        .filter((addon) => serves(addon, 'subtitles', type, videoId))
        .map(async ({ transportUrl }) => {
            const { subtitles } = await ask(getAddonUrl(transportUrl, 'subtitles', type, videoId));
            return { addon: transportUrl, subtitles };
        }));
    return answers.flatMap(({ addon, subtitles }) => toSubtitles(subtitles, addon));
};

const toSubtitles = (entries: unknown, addon: string): Subtitle[] => (Array.isArray(entries) ? entries : [])
    .map((entry, place) => toSubtitle(entry, addon, place))
    .filter((subtitle): subtitle is NonNullable<typeof subtitle> => subtitle !== null);

// Has the engine keep a film with all that it needs to play without the internet.
const askForFilm = async ({ film, source, addons, subtitleLanguages }: Props) => {
    const link = getDownloadLink(source.stream);
    if (link === null) throw new Error('Nothing to download');
    // Somebody else can be here when the add-ons have answered.
    const owner = getDownloadsAccount();
    const [meta, found] = await Promise.all([askForMeta(film, addons), askForSubtitles(source, addons)]);
    const own = (source.stream as Stream & { subtitles?: unknown }).subtitles;
    const { name, description, behaviorHints } = source.stream;
    const { poster, background, logo } = film;
    await addDownload(owner, {
        link,
        about: { film, stream: { name, description, behaviorHints } },
        meta,
        source,
        pictures: Object.fromEntries(Object.entries({ poster, background, logo }).filter(([, address]) => isWebLink(address))) as Record<string, string>,
        subtitles: chooseSubtitles([...toSubtitles(own, ''), ...found], subtitleLanguages, {
            names: [behaviorHints?.filename],
            words: `${name ?? ''}\n${description ?? ''}`,
            season: film.season,
            episode: film.episode,
        }),
    });
};

export default askForFilm;
