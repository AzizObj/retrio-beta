// Copyright (C) 2026 The Noir Authors

import type { Library } from '../OnDevice';
import { inTurns } from './inTurns';
import { readMarks } from './marks';

// The watched episodes of a title by their ids, as the core writes them: `["tt0903747:1:", 1, 7]` are the first seven of a
// season, and an id that does not end with a number stands as it is.
export type Part = string | [before: string, from: number, to: number];

const HIGHEST = 0xffffffff;

const isPart = (value: unknown): value is Part => typeof value === 'string' || Array.isArray(value) && value.length === 3 &&
    typeof value[0] === 'string' && value[0].endsWith(':') && Number.isInteger(value[1]) && Number.isInteger(value[2]) &&
    value[1] >= 0 && value[1] <= value[2] && value[2] <= HIGHEST;

// Null when the title does not know them. The core does not read them either when one of them is something else.
const readEpisodes = (value: unknown): Part[] | null => Array.isArray(value) && value.every(isPart) ? value : null;
const getEpisodes = ({ state }: Library[string]) => readEpisodes((state as { watchedVideos?: unknown }).watchedVideos);

const toRun = (part: Part): Part => {
    const [, before, number] = typeof part === 'string' ? /^([^]*:)(0|[1-9]\d{0,8})$/.exec(part) ?? [] : [];
    return before === undefined ? part : [before, Number(number), Number(number)];
};

const compare = <T>(one: T, other: T) => one < other ? -1 : one > other ? 1 : 0;

// Each of them once, in the order of the core.
const joinEpisodes = (parts: Part[]): Part[] => {
    const all = parts.map(toRun);
    const runs = all.filter((part) => typeof part !== 'string').sort((one, other) => compare(one[0], other[0]) || one[1] - other[1]);
    const joined: Exclude<Part, string>[] = [];
    runs.forEach(([before, from, to]) => {
        const last = joined[joined.length - 1];
        if (last !== undefined && last[0] === before && from <= last[2] + 1) last[2] = Math.max(last[2], to);
        else joined.push([before, from, to]);
    });
    return [...joined, ...Array.from(new Set(all.filter((part) => typeof part === 'string'))).sort(compare)];
};

// Each of them by its id. No show has more, and a number that is too high to be true must not stop the app.
const MOST_IDS = 20000;
const listEpisodes = (parts: Part[]): string[] => {
    const ids: string[] = [];
    parts.forEach((part) => {
        if (typeof part === 'string') ids.push(part);
        else for (let number = part[1]; number <= part[2] && ids.length < MOST_IDS; number++) ids.push(`${part[0]}${number}`);
    });
    return ids;
};

const countEpisodes = (parts: Part[]) => parts.reduce((count, part) => count + (typeof part === 'string' ? 1 : part[2] - part[1] + 1), 0);

// An account only knows places in the list of episodes that Stremio had, and the list of this app is another one. So that list
// is asked for once, while the library comes along, and every mark gets the id of its episode. Where it cannot be had, the
// marks stay as they are, and the core finds their places as well as it can.
const LISTS = 'https://v3-cinemeta.strem.io/meta/series/';
// All of them together. Nobody waits longer than that for their library.
const PATIENCE = 20 * 1000;

const readTime = (value: unknown) => typeof value === 'string' && Date.parse(value) || -Infinity;

// The order in which the core counts them.
const askForList = async (id: string, signal: AbortSignal): Promise<string[]> => {
    const response = await fetch(`${LISTS}${id}.json`, { signal, credentials: 'omit' });
    const videos: unknown = response.ok ? (await response.json())?.meta?.videos : null;
    if (!Array.isArray(videos)) return [];
    const getPlace = ({ season, episode, released }: Record<string, unknown>) => {
        return [...(Number.isInteger(season) && Number.isInteger(episode) ? [Number(season), Number(episode)] : [-1, -1]), readTime(released)];
    };
    // The first one counts when an episode is there twice.
    const ids = videos.map((video) => video?.id);
    return videos
        .filter((video, index) => typeof video?.id === 'string' && ids.indexOf(video.id) === index)
        .map((video): [string, number[]] => [video.id, getPlace(video)])
        .sort(([, one], [, other]) => compare(one[0], other[0]) || compare(one[1], other[1]) || compare(one[2], other[2]))
        .map(([id]) => id);
};

// An episode can be gone from the list since it was watched, and nobody knows then which one it was.
type Named = { ids: string[], isWhole: boolean };

// Null when the last watched one is not in the list: it is the list of something else then.
const nameMarks = async (marks: string, list: string[]): Promise<Named | null> => {
    const read = await readMarks(marks);
    const last = read === null ? -1 : list.indexOf(read.last);
    if (read === null || last < 0) return null;
    const moved = read.place - 1 - last;
    const isMarked = (place: number) => place >= 0 && (read.bits[place >> 3] >> (place & 7) & 1) === 1;
    const ids = list.filter((_id, index) => isMarked(index + moved));
    const all = Array.from({ length: read.bits.length * 8 }, (_bit, place) => place).filter(isMarked);
    return { ids, isWhole: ids.length === all.length };
};

type NamedTitle = { title: Library[string], isWhole: boolean };

const nameTitle = async (title: Library[string], signal: AbortSignal): Promise<NamedTitle> => {
    const { watched, otherMarks, ...state } = title.state as { watched?: string | null, otherMarks?: string[] };
    const marks = [watched, ...(otherMarks ?? [])].filter((marks): marks is string => typeof marks === 'string');
    if (title.type !== 'series' || !/^tt\d+$/.test(title._id) || marks.length === 0 || getEpisodes(title) !== null) return { title, isWhole: true };

    const list = await askForList(title._id, signal).catch((): string[] => []);
    const named = await Promise.all(marks.map((marks) => nameMarks(marks, list)));
    if (named.every((some) => some === null)) return { title, isWhole: true };
    const left = marks.filter((_marks, index) => named[index] === null);
    const watchedVideos = joinEpisodes(named.flatMap((some) => some?.ids ?? []));
    return {
        title: { ...title, state: { ...state, watched, watchedVideos, ...(left.length > 0 ? { otherMarks: left } : {}) } },
        isWhole: named.every((some) => some === null || some.isWhole),
    };
};

// Tells also how many titles came without some of their marks. Nobody is asked any more once the person has gone away.
const nameEpisodes = async (library: Library, away: AbortSignal): Promise<{ titles: Library, lost: number }> => {
    const signal = AbortSignal.any([away, AbortSignal.timeout(PATIENCE)]);
    const ids = Object.keys(library);
    const named = await inTurns(Object.values(library), (title) => nameTitle(title, signal));
    return { titles: Object.fromEntries(named.map(({ title }, index) => [ids[index], title])), lost: named.filter(({ isWhole }) => !isWhole).length };
};

export { countEpisodes, getEpisodes, joinEpisodes, listEpisodes, nameEpisodes, readEpisodes };
