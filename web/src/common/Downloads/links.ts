// Copyright (C) 2026 The Noir Authors

import { getStreamAddon } from 'stremio/common/savedStreamLink';
import type { Download, DownloadedFilm } from './engine';

const ADDRESS = /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/saved\/([0-9a-f]{16})\/film$/;

// The download that a source plays, null for every other source.
export const getDownloadId = (stream: Pick<Stream, 'url'> | null | undefined): string | null => ADDRESS.exec(stream?.url ?? '')?.[1] ?? null;

// The downloads of a title that are all here: the film itself, or some of its episodes.
export const findKept = (films: Download[], titleId: string | undefined): Download[] =>
    films.filter(({ state, about: { film } }) => state === 'ready' && film.id === titleId);

// The download of this very film or episode. One that stopped for good counts only when there is no other.
export const findDownload = (films: Download[], { id, videoId }: Pick<DownloadedFilm, 'id' | 'videoId'>): Download | null => {
    const same = films.filter(({ about: { film } }) => film.id === id && (film.videoId ?? film.id) === (videoId ?? id));
    return same.find(({ state }) => state === 'ready') ?? same.find(({ state }) => state !== 'failed') ?? same[0] ?? null;
};

// Whether a link plays a download. A saved one can outlive its film, so nobody goes on with it.
export const isKeptLink = (link: string | null): boolean => /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/saved\//.test(getStreamAddon(link) ?? '');

// The engine is also the add-on of every film that it keeps, so its words come without the internet too.
export const getDownloadAddon = (base: string, id: string) => new URL(`/saved/${id}/addon/manifest.json`, base).href;

// The source that plays a download. It has the names of the one it came from, so the app knows them for the same.
export const toStream = ({ id, about, subtitles }: Download, base: string): Stream => ({
    ...about.stream,
    url: new URL(`/saved/${id}/film`, base).href,
    subtitles: subtitles.filter(({ here }) => here).map(({ key, lang, label }) => ({
        id: `${id}-${key}`,
        lang,
        label: label || undefined,
        url: new URL(`/saved/${id}/${key}`, base).href,
    })),
} as Stream);

export const toPlayerLink = async (encodeStream: (stream: Stream) => Promise<string | null>, download: Download, base: string): Promise<string> => {
    const { id, type, videoId } = download.about.film;
    const addon = getDownloadAddon(base, download.id);
    const segment = await encodeStream(toStream(download, base));
    if (segment === null) throw new Error('The core does not read the link of a download');
    const parts = [segment, addon, addon, type, id, videoId ?? id];
    return `#/player/${parts.map(encodeURIComponent).join('/')}`;
};
