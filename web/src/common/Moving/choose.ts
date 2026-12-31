// Copyright (C) 2026 The Noir Authors

import type { Library } from '../OnDevice';
import type { Found } from './account';
import { countEpisodes, getEpisodes, joinEpisodes, readEpisodes } from './episodes';
import { cleanMarks } from './marks';

// What comes along from an account, in the form that the core reads. The core refuses a whole library for one title that
// is not whole, so every title is written anew here.
type Values = Record<string, unknown>;

export type Addon = Values & {
    manifest: Values & { id: string, name: string },
    transportUrl: string,
    flags: Values,
};

// What the account has that cannot come along: titles, add-ons, and titles that come without their marks.
export type Lost = {
    titles: number,
    addons: number,
    marks: number,
};

export type Chosen = {
    titles: Library,
    addons: Addon[],
    lost: Lost,
    // What was read: a whole account, one of its profiles, or nothing.
    source: 'account' | 'profile' | 'nothing',
};

export type Counts = {
    films: number,
    series: number,
    others: number,
    // Films and series to go on with.
    started: number,
    // What is not in the library, but was watched.
    marks: number,
};

const isObject = (value: unknown): value is Values => typeof value === 'object' && value !== null && !Array.isArray(value);
const toText = (value: unknown) => typeof value === 'string' && value !== '' ? value : null;
const toNumber = (value: unknown) => typeof value === 'number' && value > 0 ? Math.min(Math.floor(value), Number.MAX_SAFE_INTEGER) : 0;
// Some are kept as a number in old libraries.
const toCount = (value: unknown) => Math.min(value === true ? 1 : toNumber(value), 0xffffffff);

const toDate = (value: unknown) => {
    const time = typeof value === 'string' || typeof value === 'number' ? new Date(value).getTime() : NaN;
    const date = Number.isNaN(time) ? '' : new Date(time).toISOString();
    // A year with more than four digits is written in another way.
    return /^\d{4}-/.test(date) ? date : null;
};

const toTitle = (value: unknown, watched: string | null): Library[string] | null => {
    if (!isObject(value)) return null;
    const [id, name, type, changed] = [toText(value._id), value.name, toText(value.type), toDate(value._mtime)];
    if (id === null || typeof name !== 'string' || type === null || changed === null) return null;

    const state = isObject(value.state) ? value.state : {};
    // Only an account that knows the episodes by their ids has them. An empty list says nothing about the other marks.
    const videos = readEpisodes(state.watchedVideos);
    const watchedVideos = videos?.length === 0 && watched !== null ? null : videos;
    const hints = isObject(value.behaviorHints) ? value.behaviorHints : {};
    return {
        _id: id,
        name,
        type,
        poster: toText(value.poster),
        posterShape: ['poster', 'landscape', 'square'].includes(value.posterShape as string) ? value.posterShape : 'poster',
        removed: value.removed === true,
        temp: value.temp === true,
        _ctime: toDate(value._ctime),
        _mtime: changed,
        state: {
            lastWatched: toDate(state.lastWatched),
            timeWatched: toNumber(state.timeWatched),
            timeOffset: toNumber(state.timeOffset),
            overallTimeWatched: toNumber(state.overallTimeWatched),
            timesWatched: toCount(state.timesWatched),
            flaggedWatched: toCount(state.flaggedWatched),
            duration: toNumber(state.duration),
            video_id: toText(state.video_id),
            watched,
            ...(watchedVideos !== null ? { watchedVideos: joinEpisodes(watchedVideos) } : {}),
            noNotif: state.noNotif === true,
        },
        behaviorHints: {
            defaultVideoId: toText(hints.defaultVideoId),
            featuredVideoId: toText(hints.featuredVideoId),
            hasScheduledVideos: hints.hasScheduledVideos === true,
            ...(hints.isLive === true ? { isLive: true } : {}),
        },
    };
};

// The marks that are only places in a list. Next to the ids of the episodes the first ones say nothing: they are for an app
// that does not know the ids.
const getMarks = (title: Library[string]): string[] => {
    const { watched, otherMarks } = title.state as { watched?: string | null, otherMarks?: string[] };
    return [getEpisodes(title) === null ? watched : null, ...(otherMarks ?? [])].filter((marks): marks is string => typeof marks === 'string');
};

const hasMarks = (title: Library[string]) => getMarks(title).length > 0 || (getEpisodes(title) ?? []).length > 0;

const isShown = ({ removed, temp }: Library[string]) => !removed || temp;

const wasWatched = (title: Library[string]) => {
    const { timeOffset, timesWatched, flaggedWatched } = title.state as Record<string, unknown>;
    return Boolean(timeOffset || timesWatched || flaggedWatched) || hasMarks(title);
};

const getFoundMarks = (value: unknown) => isObject(value) && isObject(value.state) ? toText(value.state.watched) : null;

// Whoever read the account knows that marks are missing, and says so.
const lacksMarks = (value: unknown) => isObject(value) && isObject(value.state) && value.state.lacksMarks === true;

const isGone = (value: unknown) => isObject(value) && value.removed === true && value.temp !== true;

// What was taken out of the library stays out of it, and comes along only for its marks.
const chooseTitles = async (found: unknown[]) => {
    const marks = await Promise.all(found.map((value) => cleanMarks(getFoundMarks(value))));
    const all = found.map((value, index) => toTitle(value, marks[index].text));
    const titles = all.filter((title): title is Library[string] => title !== null && (isShown(title) || wasWatched(title)));
    const isLost = (index: number) => all[index] === null && !isGone(found[index]);
    return {
        titles: joinAll(titles, joinTitle),
        lost: found.filter((_value, index) => isLost(index)).length,
        lostMarks: found.filter((value, index) => !isLost(index) &&
            (lacksMarks(value) || getFoundMarks(value) !== null && (all[index] === null || !marks[index].isWhole))).length,
    };
};

const wasPlayed = ({ state }: Library[string]) => {
    const { video_id, timeOffset, timesWatched } = state as Values;
    return Boolean(video_id || timeOffset || timesWatched);
};

const getTime = (value: unknown) => typeof value === 'string' ? Date.parse(value) || 0 : 0;
const getLast = ({ state }: Library[string]) => (state as Values).lastWatched;

// Where somebody stopped, as a whole, comes from the side where they watched last. A title can also be newer because it was
// put into the library, and that says nothing about it.
const choosePlace = (newer: Library[string], older: Library[string]): Values => {
    const [state, before] = [newer.state, older.state] as Values[];
    const isLater = isShown(older) && getTime(before.lastWatched) > getTime(state.lastWatched);
    const from = wasPlayed(older) && (!wasPlayed(newer) || !isShown(newer) && isShown(older) || isLater) ? older : newer;
    const { video_id, timeOffset, timeWatched, duration, flaggedWatched } = from.state as Values;
    // Nobody goes on with what they took out of their library, only because the other side has it.
    const isOver = !isShown(from) && (isShown(newer) || isShown(older));
    return { video_id, timeOffset: isOver ? 0 : timeOffset, timeWatched, duration, flaggedWatched };
};

const sort = (here: Library[string], found: Library[string]) => Date.parse(found._mtime) > Date.parse(here._mtime) ? [found, here] : [here, found];

// The watched episodes of both sides, and how many marks that are. When one side knows the ids, the places that the other one
// has wait until the core knows the episodes, but not the same places that the ids came from.
const joinMarks = (newer: Library[string], older: Library[string]): { marks: Values, more: number } => {
    const named = [newer, older].filter((title) => getEpisodes(title) !== null);
    const known = named.filter((title) => !getMarks(title).includes((title.state as Values).watched as string)).map((title) => (title.state as Values).watched);
    const places = Array.from(new Set(getMarks(newer).concat(getMarks(older)))).filter((marks) => !known.includes(marks));
    if (named.length === 0) {
        const [watched, ...otherMarks] = places;
        return { marks: { ...(watched === undefined ? {} : { watched }), ...(otherMarks.length > 0 ? { otherMarks } : {}) }, more: otherMarks.length };
    }
    const watchedVideos = joinEpisodes(named.flatMap((title) => getEpisodes(title) ?? []));
    const { watched = null } = named[0].state as Values;
    return { marks: { watched, watchedVideos, ...(places.length > 0 ? { otherMarks: places } : {}) }, more: places.length + countEpisodes(watchedVideos) };
};

// Another device can have the newer one as it was, with the same time. The one with more in it has to win there.
const settle = (newer: Library[string], joined: Library[string], more: number): Library[string] => {
    // The core writes the state in another order.
    const toBare = ({ state, ...title }: Library[string]) => JSON.stringify([{ ...title, _mtime: null }, Object.entries(state as Values).filter(([, value]) => value !== undefined).sort(([one], [other]) => one < other ? -1 : 1)]);
    return toBare(joined) === toBare(newer) ? newer : { ...joined, _mtime: new Date(Date.parse(newer._mtime) + 1 + more).toISOString() };
};

// A title of the library stays in it, also when the other side only has it because it was played. The marks of both come
// along, and the core joins them when it knows the episodes.
const joinTitle = (here: Library[string], found: Library[string]): Library[string] => {
    const [newer, older] = sort(here, found);
    const { otherMarks: _marks, ...state } = newer.state as Values;
    const before = older.state as Values;
    const most = (key: string) => Math.max(Number(state[key]) || 0, Number(before[key]) || 0);
    // The core also sets it when a title is put into the library, and tells nothing about the episodes before it.
    const sides = [newer, older];
    const watchedSides = sides.filter((side) => wasPlayed(side) || hasMarks(side));
    const [last = null] = (watchedSides.length > 0 ? watchedSides : sides).map(getLast).filter((date) => typeof date === 'string').sort((one, other) => getTime(other) - getTime(one));
    const { marks, more } = joinMarks(newer, older);
    const removed = here.removed && found.removed;
    const [created, other] = newer.removed && !older.removed ? [older, newer] : [newer, older];
    return settle(newer, {
        ...newer,
        // What was only played can come without them.
        name: newer.name || older.name,
        poster: newer.poster ?? older.poster,
        removed,
        temp: removed && (here.temp || found.temp),
        _ctime: created._ctime ?? other._ctime ?? null,
        state: {
            ...state,
            ...choosePlace(newer, older),
            lastWatched: last,
            timesWatched: most('timesWatched'),
            overallTimeWatched: most('overallTimeWatched'),
            watched: null,
            ...marks,
            noNotif: state.noNotif === true || before.noNotif === true,
        },
    }, more);
};

// For somebody who gets back what they had: the newer one of two counts, and no marks are lost. The poster that is here
// stays, because a backup has none with a key in its address.
const joinNewest = (here: Library[string], found: Library[string]): Library[string] => {
    const [newer, older] = sort(here, found);
    const { marks, more } = joinMarks(newer, older);
    const { otherMarks: _marks, ...state } = newer.state as Values;
    return settle(newer, {
        ...newer,
        ...(here.poster ? { poster: here.poster } : {}),
        state: { ...state, ...marks },
    }, more);
};

const joinAll = (all: Library[string][], join: typeof joinTitle): Library => {
    const joined = new Map<string, Library[string]>();
    all.forEach((title) => {
        const before = joined.get(title._id);
        joined.set(title._id, before === undefined ? title : join(before, title));
    });
    return Object.fromEntries(joined);
};

const joinTitles = (here: Library, found: Library, join = joinTitle) => joinAll(Object.values(here).concat(Object.values(found)), join);

const isOwn = ({ flags }: Partial<Addon>) => flags?.official !== true && flags?.protected !== true;

// The core refuses all the add-ons for one that is not whole, so each is asked for what the core asks for.
const VERSION = /^(0|[1-9]\d{0,14})\.(0|[1-9]\d{0,14})\.(0|[1-9]\d{0,14})(-(0|[1-9]\d*|\d*[a-z-][\da-z-]*)(\.(0|[1-9]\d*|\d*[a-z-][\da-z-]*))*)?(\+[\da-z-]+(\.[\da-z-]+)*)?$/i;
type Check = (value: unknown) => boolean;
const isText: Check = (value) => typeof value === 'string';
const isBoolean: Check = (value) => typeof value === 'boolean';
const isIndex: Check = (value) => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 0xffffffff;
const listOf = (check: Check): Check => (value) => Array.isArray(value) && value.every(check);
const orNone = (check: Check): Check => (value) => value === undefined || check(value);
const orNull = (check: Check): Check => (value) => value === undefined || value === null || check(value);
const shapeOf = (checks: Record<string, Check>): Check => (value) => isObject(value) && Object.entries(checks).every(([key, check]) => check(value[key]));

const isExtra = shapeOf({ name: isText, isRequired: orNone(isBoolean), options: orNull(listOf(isText)), optionsLimit: orNone(isIndex) });
const hasExtra = shapeOf({ extra: listOf(isExtra) });
const hasShortExtra = shapeOf({ extraRequired: orNone(listOf(isText)), extraSupported: orNone(listOf(isText)) });
const isCatalog: Check = (value) => shapeOf({ id: isText, type: isText, name: orNull(isText) })(value) && (hasExtra(value) || hasShortExtra(value));
const isResource: Check = (value) => isText(value) || shapeOf({ name: isText, types: orNull(listOf(isText)), idPrefixes: orNull(listOf(isText)) })(value);
const isHints = shapeOf({ adult: orNone(isBoolean), p2p: orNone(isBoolean), configurable: orNone(isBoolean), configurationRequired: orNone(isBoolean), epgProvider: orNone(isBoolean) });
const isManifest = shapeOf({
    id: (value) => toText(value) !== null,
    version: (value) => isText(value) && VERSION.test(value as string),
    name: isText,
    contactEmail: orNull(isText),
    description: orNull(isText),
    types: listOf(isText),
    resources: listOf(isResource),
    idPrefixes: orNull(listOf(isText)),
    catalogs: orNone(listOf(isCatalog)),
    addonCatalogs: orNone(listOf(isCatalog)),
    // Some servers write an empty object as an empty list, and the core takes it.
    behaviorHints: orNone((value) => isHints(value) || (Array.isArray(value) && value.length === 0)),
});

// As the core writes it, so the same address is not taken for another one.
const toAddress = (value: unknown) => {
    const url = typeof value === 'string' && URL.canParse(value) ? new URL(value) : null;
    return url !== null && /^https?:$/.test(url.protocol) ? url.href : null;
};

const toAddon = (value: unknown): Addon | null => {
    if (!isObject(value) || !isManifest(value.manifest)) return null;
    const transportUrl = toAddress(value.transportUrl);
    const flags = isObject(value.flags) ? value.flags : {};
    return transportUrl === null ? null : {
        manifest: value.manifest as Addon['manifest'],
        transportUrl,
        flags: { official: flags.official === true, protected: flags.protected === true },
    };
};

// The files of a computer, as its own streaming server tells them. This one has its own.
const isFilesOfComputer = (addon: Addon) => !isOwn(addon) && /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(addon.transportUrl);

const chooseAddons = (found: unknown[]) => {
    const all = found.map(toAddon);
    return {
        addons: all.filter((addon): addon is Addon => addon !== null && !isFilesOfComputer(addon)),
        // The app has its own copy of the others.
        lost: all.filter((addon, index) => addon === null && !(isObject(found[index]) && !isOwn(found[index]))).length,
    };
};

const choose = async (found: Found): Promise<Chosen> => {
    const { titles, lost, lostMarks } = await chooseTitles(found.titles);
    const { addons, lost: lostAddons } = chooseAddons(found.addons);
    return { titles, addons, lost: { titles: lost, addons: lostAddons, marks: lostMarks }, source: found.profiles > 1 ? 'profile' : 'account' };
};

// Somebody who is signed in goes on without the account, and nobody could read it.
const NOTHING: Chosen = { titles: {}, addons: [], lost: { titles: 0, addons: 0, marks: 0 }, source: 'nothing' };

// Somebody who added nothing here yet gets the order of the account, because the first add-ons fill Home and give the
// first sources. Otherwise the order here stays, and the new ones come after it.
const joinAddons = <T extends Partial<Addon>>(here: T[], found: Addon[]): (T | Addon)[] => {
    const [first, second] = here.some(isOwn) ? [here, found] : [found, here];
    const urls = new Set(first.map(({ transportUrl }) => transportUrl));
    // The app has its own copy of what everybody starts with, which can have another address than theirs. An add-on of
    // somebody's own can have the same id, and is not that copy.
    const ids = new Set(first.filter((addon) => !isOwn(addon)).map(({ manifest }) => manifest?.id));
    return [...first, ...second.filter((addon) => !urls.has(addon.transportUrl) && (isOwn(addon) || !ids.has(addon.manifest?.id)))];
};

const countTitles = (library: Library): Counts => {
    const counts = { films: 0, series: 0, others: 0, started: 0, marks: 0 };
    Object.values(library).forEach((title) => {
        const isStarted = isShown(title) && Number((title.state as Values).timeOffset) > 0;
        if (title.removed && !isStarted) {
            counts.marks++;
            return;
        }
        if (isStarted) counts.started++;
        if (title.removed) return;
        if (title.type === 'movie') counts.films++;
        else if (title.type === 'series') counts.series++;
        else counts.others++;
    });
    return counts;
};

// Of everybody who comes along.
const addUp = <T extends Record<string, number>>(all: T[]): T => all.reduce((sum, one) => Object.fromEntries(Object.entries(sum).map(([key, count]) => [key, count + one[key]])) as T);

export { addUp, NOTHING, choose, countTitles, isOwn, joinAddons, joinMarks, joinNewest, joinTitles };
