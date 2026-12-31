// Copyright (C) 2026 The Noir Authors

import { useEffect, useMemo, useState } from 'react';
import { getAddress } from './engine';
import useEngine from './useEngine';

// The files of a series have the English titles of its episodes in their names, and the app can show Arabic ones. So
// whoever has to tell a file by its title asks for the English ones too.
type Titled = Pick<Video, 'id' | 'title' | 'season' | 'episode'>;

const ENGLISH = 'en';
// The page can choose a source without them, and then it knows less.
const PATIENCE = 3 * 1000;

// By the title and the engine. One that failed is not asked again at once, so the next episodes do not wait for it too.
const known = new Map<string, Map<string, string>>();
const failed = new Map<string, number>();
const REST = 60 * 1000;
const NO_TITLES = new Map<string, string>();

const readTitles = (body: unknown): Map<string, string> => {
    const videos = (body as { meta?: { videos?: unknown } } | null)?.meta?.videos;
    const pairs = (Array.isArray(videos) ? videos : [])
        .map((video): [unknown, unknown] => [video?.id, video?.name ?? video?.title])
        .filter((pair): pair is [string, string] => pair.every((part) => typeof part === 'string' && part !== ''));
    return new Map(pairs);
};

// Null when nobody has to be asked: the page has the English ones, or the title is not from TMDB.
const getUrl = (titleId: string, type: string, language: string, hasEngine: boolean): string | null => {
    return language.startsWith('ar') && hasEngine && /^tt\d+$/.test(titleId) && type === 'series' ?
        getAddress(ENGLISH)?.replace(/manifest\.json$/, `meta/${type}/${titleId}.json`) ?? null
        :
        null;
};

const askForTitles = async (url: string): Promise<Map<string, string>> => {
    const answer = known.get(url);
    if (answer !== undefined) return answer;
    if (Date.now() - (failed.get(url) ?? 0) < REST) return NO_TITLES;
    const titles = await fetch(url, { signal: AbortSignal.timeout(PATIENCE) })
        .then(async (response) => response.ok ? readTitles(await response.json()) : NO_TITLES)
        .catch(() => NO_TITLES);
    if (titles.size > 0) known.set(url, titles);
    else failed.set(url, Date.now());
    return titles;
};

type Title = { id: string, type: string, videos: Video[] };

const NOTHING: Titled[] = [];

const isSameList = (one: Titled[], other: Titled[]) => one.length === other.length &&
    one.every(({ id, title }, place) => id === other[place].id && title === other[place].title);

// The episodes with the titles that files have. They wait for these only as long as it is worth it.
const useEpisodeTitles = (title: Title | null, language: string): { episodes: Titled[], isWaiting: boolean } => {
    const engine = useEngine();
    const url = title !== null && title.videos.length > 1 ? getUrl(title.id, title.type, language, engine !== null) : null;
    const [answer, setAnswer] = useState<{ url: string, titles: Map<string, string> } | null>(null);
    useEffect(() => {
        if (url === null) return;
        let active = true;
        askForTitles(url).then((titles) => {
            if (active) setAnswer({ url, titles });
        });
        return () => {
            active = false;
        };
    }, [url]);

    const titles = url === null ? null : known.get(url) ?? (answer?.url === url ? answer.titles : null);
    const videos = title?.videos;
    const episodes = useMemo(() => {
        if (videos === undefined) return NOTHING;
        return titles === null || titles.size === 0 ? videos : videos.map((video) => {
            const name = titles.get(video.id);
            return name === undefined ? video : { id: video.id, title: name, season: video.season, episode: video.episode };
        });
    }, [videos, titles]);
    // The core gives a new list with every change, also when nothing in it is new.
    const [last, setLast] = useState(episodes);
    const isNew = !isSameList(last, episodes);
    if (isNew) setLast(episodes);
    return { episodes: isNew ? episodes : last, isWaiting: url !== null && titles === null };
};

export type { Titled };
export { readTitles };
export default useEpisodeTitles;
