// Copyright (C) 2026 The Noir Authors

import type { Episode, Films } from './films';
import { inTurns } from './inTurns';

// Nuvio keeps three lists: the library, how far everything was played, and what was watched. Here one title is all of that
// together, in the form that an account of Stremio gives it, so both come along in the same way.
type Row = Record<string, unknown>;
export type Lists = { library: Row[], progress: Row[], watched: Row[] };

type Kind = 'movie' | 'series';

// An episode, a film, or a whole series that was marked at once.
type Seen = { season: number | null, episode: number | null, video: string | null, at: number };
type Play = Seen & { time: number, duration: number };

type Title = {
    id: string,
    type: string,
    // Null when it was only played or marked.
    row: Row | null,
    name: string,
    poster: string | null,
    plays: Play[],
    marks: Seen[],
};

const DAY = 24 * 60 * 60 * 1000;
// Somebody who finished an episode this lately goes on with the next one. After more time they have stopped.
const LATELY = 90 * DAY;
// Nuvio takes a video for watched from here on.
const OVER = 0.9;
// No film is this short in milliseconds, so it is a time in seconds, as old versions of Nuvio kept it.
const SHORTEST = 60 * 1000;
// And no day of today is this small, or later than the last one that a library can keep.
const FIRST_DAY = 100 * 1000 * 1000 * 1000;
const LAST_DAY = Date.UTC(9999, 11, 31);

const SERIES = ['series', 'show', 'tvshow', 'anime'];
// These sites count the episodes without seasons.
const WITHOUT_SEASONS = /^(kitsu|mal|anilist|anidb):/;
const AT_TMDB = /^(?:tmdb:)?(?:(?:movie|tv|series):)?(\d+)$/;
const AT_IMDB = /^tt\d{5,10}$/;
const EPISODE_AT_IMDB = /^tt\d{5,10}:(\d{1,5}):(\d{1,5})$/;
const SHOW_AT_TMDB = /^(?:tmdb:)?(?:tv|series):\d+$/;

const toText = (value: unknown) => typeof value === 'string' ? value.trim() : '';
// Big numbers of a database can come as text.
const toNumber = (value: unknown) => {
    const number = typeof value === 'number' || typeof value === 'string' && value !== '' ? Number(value) : NaN;
    return Number.isFinite(number) && number > 0 ? number : 0;
};
const toIndex = (value: unknown) => {
    const number = typeof value === 'number' || typeof value === 'string' && value !== '' ? Number(value) : NaN;
    return Number.isInteger(number) && number >= 0 ? number : null;
};
const toDay = (value: unknown) => {
    const number = toNumber(value);
    const time = number < FIRST_DAY ? number * 1000 : number;
    return time <= LAST_DAY ? time : 0;
};
const toPicture = (value: unknown) => /^https?:\/\//i.test(toText(value)) && URL.canParse(toText(value)) ? toText(value) : null;

const toType = (row: Row, id: string) => {
    const type = toText(row.content_type).toLowerCase();
    if (type === 'movie' || type === 'film') return 'movie';
    // Everybody else calls a channel "tv", and it has neither a number nor episodes.
    const isShow = type === 'tv' && (AT_IMDB.test(id) || AT_TMDB.test(id) || WITHOUT_SEASONS.test(id));
    if (SERIES.includes(type) || isShow || SHOW_AT_TMDB.test(id) || toIndex(row.episode) !== null) return 'series';
    return type === '' ? 'movie' : type;
};

const toSeen = (row: Row, at: unknown): Seen => {
    const video = toText(row.video_id) || null;
    // The numbers can also be only in the id of the episode.
    const [, season, episode] = EPISODE_AT_IMDB.exec(video ?? '') ?? [];
    return { season: toIndex(row.season ?? season), episode: toIndex(row.episode ?? episode), video, at: toDay(at) };
};

const toPlay = (row: Row): Play => {
    const duration = toNumber(row.duration);
    const unit = duration > 0 && duration < SHORTEST ? 1000 : 1;
    return { ...toSeen(row, row.last_watched), time: toNumber(row.position) * unit, duration: duration * unit };
};

const isOver = ({ time, duration }: Play) => duration > 0 && time >= duration * OVER;

const byLatest = (one: Seen, other: Seen) => other.at - one.at;

const toKind = (type: string): Kind | null => type === 'movie' || type === 'series' ? type : null;

// Each title once, with what every list says about it.
const collect = ({ library, progress, watched }: Lists, toOwnId: (id: string, type: string) => string): Title[] => {
    const titles = new Map<string, Title>();
    const find = (row: Row): Title | null => {
        const id = toText(row.content_id);
        if (id === '') return null;
        const type = toType(row, id);
        const ownId = toOwnId(id, type);
        const title = titles.get(ownId) ?? { id: ownId, type, row: null, name: '', poster: null, plays: [], marks: [] };
        titles.set(ownId, title);
        // One list can know better than another what it is.
        if (type === 'series') title.type = type;
        return title;
    };
    library.forEach((row) => {
        const title = find(row);
        if (title === null) return;
        // It can be there twice, by its number at TMDB and by the one at IMDb.
        Object.assign(title, { row: title.row ?? row, name: title.name || toText(row.name), poster: title.poster ?? toPicture(row.poster) });
    });
    progress.forEach((row) => find(row)?.plays.push(toPlay(row)));
    watched.forEach((row) => {
        const title = find(row);
        title?.marks.push(toSeen(row, row.watched_at));
        if (title?.name === '') title.name = toText(row.title);
    });
    titles.forEach(({ plays, marks }) => {
        plays.sort(byLatest);
        marks.sort(byLatest);
    });
    return Array.from(titles.values());
};

const findNumbers = async (lists: Lists, films: Films) => {
    const wanted = new Map<string, [Kind, string]>();
    Object.values(lists).flat().forEach((row) => {
        const id = toText(row.content_id);
        const [, number] = AT_TMDB.exec(id) ?? [];
        const kind = toKind(toType(row, id));
        if (number !== undefined && kind !== null) wanted.set(`${kind} ${id}`, [kind, number]);
    });
    const found = await inTurns(Array.from(wanted), async ([key, [kind, number]]): Promise<[string, string | null]> => [key, await films.toImdb(kind, number)]);
    return new Map(found);
};

// The id that an add-on has for it. Nuvio writes the season and the episode next to it.
const toEpisodeId = ({ id }: Title, { season, episode, video }: Seen): string | null => {
    if (episode === null) return null;
    if (WITHOUT_SEASONS.test(id)) return `${id}:${episode}`;
    return season !== null ? `${id}:${season}:${episode}` : video;
};

const isNamed = (id: string | null): id is string => id !== null;

type Place = { video_id: string | null, timeOffset: number, duration: number };
const NO_PLACE: Place = { video_id: null, timeOffset: 0, duration: 0 };

// The core has an episode that comes next at its first millisecond, and as long as the one before it until it is played.
const goOnWith = (id: string, { duration }: Play): Place => ({ video_id: id, timeOffset: 1, duration });

const findNext = (episodes: Episode[], last: string, watched: Set<string>, now: number) => {
    const place = episodes.findIndex(({ id }) => id === last);
    return place < 0 ? undefined : episodes.slice(place + 1).find(({ id, season, released }) => season > 0 && released <= now && !watched.has(id));
};

const getLast = ({ plays, marks }: Title): Seen | undefined => [...plays, ...marks].filter(({ episode }) => episode !== null).sort(byLatest)[0];

// Whether one episode comes after another. Without both of them in the list nobody can say so.
const isAfter = (episodes: Episode[], id: string | null, other: string | null) => {
    const place = (wanted: string | null) => episodes.findIndex(({ id }) => id === wanted);
    return place(other) >= 0 && place(id) > place(other);
};

// Whether somebody stopped inside the episode that they played last. An older mark says only that they see it once more.
const isInside = (title: Title): boolean => {
    const [play] = title.plays;
    const id = play !== undefined ? toEpisodeId(title, play) : null;
    return id !== null && play.time > 0 && !isOver(play) &&
        !title.marks.some((mark) => mark.at >= play.at && (mark.episode === null || toEpisodeId(title, mark) === id));
};

const placeInSeries = (title: Title, watched: Set<string>, episodes: Episode[] | null, now: number): Place => {
    const [play] = title.plays;
    const last = getLast(title);
    // What was only marked, on another device or all at once, is nothing to go on with.
    if (play === undefined || last === undefined) return NO_PLACE;
    const id = toEpisodeId(title, play);
    const lastId = toEpisodeId(title, last);
    // Other episodes can be marked since. Those before it change nothing, and after a later one they are further.
    if (isInside(title) && (play.at >= last.at || episodes === null || !isAfter(episodes, lastId, id))) return { video_id: id, timeOffset: play.time, duration: play.duration };
    const next = lastId === null || episodes === null ? undefined : findNext(episodes, lastId, watched, now);
    return next !== undefined && last.at >= now - LATELY ? goOnWith(next.id, play) : { ...NO_PLACE, video_id: lastId };
};

// The list of a series is needed where a whole one was marked, and where somebody lately got further than their last place.
const needsEpisodes = (title: Title, now: number) => {
    const { id, type, plays: [play], marks } = title;
    if (type !== 'series' || !AT_IMDB.test(id)) return false;
    if (marks.some(({ episode }) => episode === null)) return true;
    const last = getLast(title);
    return play !== undefined && last !== undefined && last.at >= now - LATELY && !(isInside(title) && play.at >= last.at);
};

const toState = (title: Title, episodes: Episode[] | null, now: number): Row => {
    const { id, type, plays, marks } = title;
    const lastWatched = Math.max(0, ...[...plays, ...marks].map(({ at }) => at)) || null;
    if (type === 'series') {
        const [whole] = marks.filter(({ episode }) => episode === null);
        // Nobody has seen what came out after they marked all of it.
        const until = whole !== undefined ? whole.at || now : 0;
        const all = (episodes ?? []).filter(({ season, released }) => season > 0 && released <= until).map(({ id }) => id);
        const watched = new Set([...marks, ...plays.filter(isOver)].map((seen) => toEpisodeId(title, seen)).filter(isNamed).concat(all));
        // Without its list nobody can say which episodes they were. The title still says that it was watched, and the person
        // hears that some marks are missing.
        const count = whole !== undefined ? 1 : 0;
        const lacksMarks = whole !== undefined && episodes === null;
        const watchedVideos = watched.size > 0 ? { watchedVideos: Array.from(watched) } : {};
        return { lastWatched, timesWatched: count, flaggedWatched: count, lacksMarks, ...watchedVideos, ...placeInSeries(title, watched, episodes, now) };
    }
    const [play] = plays;
    const count = marks.length > 0 || plays.some(isOver) ? 1 : 0;
    // Somebody can be in the middle of a film that they have seen before.
    const isGoingOn = play !== undefined && play.time > 0 && !isOver(play) && (marks[0]?.at ?? 0) <= play.at;
    return { lastWatched, timesWatched: count, flaggedWatched: count, ...(isGoingOn ? { video_id: id, timeOffset: play.time, duration: play.duration } : { ...NO_PLACE, video_id: play !== undefined ? id : null }) };
};

const toItem = (title: Title, state: Row, now: number): Row => {
    const { id, type, row, name, poster } = title;
    const added = toDay(row?.added_at);
    // One that nobody can name would be an empty card, and its place is still there when somebody opens the title.
    const isStarted = Number(state.timeOffset) > 0 && name !== '';
    return {
        _id: id,
        type,
        name,
        poster,
        posterShape: toText(row?.poster_shape).toLowerCase(),
        removed: row === null,
        temp: row === null && isStarted,
        _ctime: added || null,
        _mtime: Math.max(added, Number(state.lastWatched)) || now,
        state,
    };
};

// Only the shelves show a name, so it is asked for only where there is none.
const nameAll = async (titles: Title[], states: Row[], films: Films) => {
    const nameless = titles.filter(({ id, name, row }, index) => name === '' && AT_IMDB.test(id) && (row !== null || Number(states[index].timeOffset) > 0));
    await Promise.all((['movie', 'series'] as Kind[]).map(async (kind) => {
        const wanted = nameless.filter(({ type }) => type === kind);
        if (wanted.length === 0) return;
        const names = await films.getNames(kind, wanted.map(({ id }) => id));
        wanted.forEach((title) => Object.assign(title, { name: names.get(title.id)?.name ?? '', poster: title.poster ?? names.get(title.id)?.poster ?? null }));
    }));
};

export const toTitles = async (lists: Lists, films: Films, now = Date.now()): Promise<unknown[]> => {
    const numbers = await findNumbers(lists, films);
    const titles = collect(lists, (id, type) => numbers.get(`${type} ${id}`) ?? id);
    const states = await inTurns(titles, async (title) => toState(title, needsEpisodes(title, now) ? await films.getEpisodes(title.id) : null, now));
    await nameAll(titles, states, films);
    return titles.map((title, index) => toItem(title, states[index], now));
};
