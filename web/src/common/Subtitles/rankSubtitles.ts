// Copyright (C) 2026 The Noir Authors

import readSubtitle, { readName, type ReleaseFacts, type Subtitle, type SubtitleFacts } from './readSubtitle';

// What is known about the video that plays.
type Film = {
    // Names of the file, from the source and from the player.
    names: (string | null | undefined)[],
    // What the source says about itself. It counts for what the name of the file does not say.
    words?: string | null,
    season?: number | null,
    episode?: number | null,
    fps?: number | null,
};

// What was found out about a subtitle after it was opened. Nothing here is guessed.
type Checked = {
    // How much of the talk it has in its time, from 0 to 1. One with half of the film has half of it.
    timing?: number | null,
    // Its text is broken, holds only a part of the film, or cannot be loaded. False once it was opened and is whole.
    isBroken?: boolean,
};

type Wish = {
    // The viewer wants the sounds written too.
    hearing: boolean,
};

// How close the release of a subtitle is to the video.
const SAME_FILE = 0;
const SAME_GROUP = 1;
const SAME_SOURCE = 2;
const NOT_SAID = 3;
const OTHER_SOURCE = 4;
const OTHER_CUT = 5;

type Options = {
    film: Film,
    // The ids of all subtitles as the add-ons are installed.
    installed: string[],
    // The subtitles of the other languages too, for what they say about these.
    everything?: Subtitle[],
    checked?: Record<string, Checked | undefined>,
    wish?: Wish,
};

// Whether its lines come with the talk of this video: for certain, most likely, nobody knows, they do not, or it is
// not a subtitle of this video at all. One question for all of them, so that they can be compared.
type Fit = 'certain' | 'likely' | 'unknown' | 'off' | 'unfit';

type Ranked<Track> = {
    track: Track,
    facts: SubtitleFacts,
    release: number,
    // From the best to the least, and only the differences that anybody would notice.
    grade: number,
    // Nothing speaks against it, so it can be chosen without asking.
    isGood: boolean,
    // It would look like no subtitle at all, or like that of another episode. Only who chooses it gets it.
    isLast: boolean,
    // Null for what is no subtitle.
    fit: Fit | null,
};

// From here on it is not a subtitle for this film.
const UNUSABLE_GRADE = 50;
const TOOL_GRADE = 100;

const isOther = <Fact>(one: Fact | null, other: Fact | null) => one !== null && other !== null && one !== other;

const isOtherEpisode = (facts: SubtitleFacts, film: Film) =>
    isOther(facts.season, film.season ?? null) || isOther(facts.episode, film.episode ?? null);

const getRelease = (facts: SubtitleFacts, video: ReleaseFacts, fps: number | null): number => {
    // A cut of its own has scenes that the other one has not, and a film from the cinema starts somewhere else.
    const isOtherCut = facts.edition !== video.edition && (facts.edition !== null || facts.family !== null) && video.name !== null;
    const isOtherFamily = isOther(facts.family, video.family);
    if (facts.name !== null && facts.name === video.name && facts.name.includes(' ')) return SAME_FILE;
    // The mark of the content is wrong now and then, and then the names say so.
    if (facts.byContent) return isOtherFamily || isOtherCut ? SAME_SOURCE : SAME_FILE;
    if (isOtherCut || (facts.family === 'cam') !== (video.family === 'cam') && facts.family !== null && video.name !== null) return OTHER_CUT;
    if (facts.group !== null && facts.group === video.group && !isOtherFamily) return SAME_GROUP;
    if (isOtherFamily) return OTHER_SOURCE;
    // Whoever uploads a subtitle often writes a wrong number here, so it only speaks against one that has nothing else.
    const isOtherSpeed = facts.fps !== null && fps !== null && Math.abs(facts.fps / fps - 1) > 0.005;
    if (isOtherSpeed) return OTHER_SOURCE;
    return facts.family !== null && video.family !== null ? SAME_SOURCE : NOT_SAID;
};

// Three steps are enough: the sync brings the lines of another release to their time.
const toStep = (release: number) => release <= SAME_SOURCE ? 0 : release === NOT_SAID ? 1 : release === OTHER_SOURCE ? 2 : 3;

// With less of the talk than this, a part of the film is missing, or it is for another video.
const WHOLE = 0.8;

// How the lines meet the talk, once that is known: well, not known, badly.
const IN_TIME = 0;
const NOT_KNOWN = 1;
const OUT_OF_TIME = 2;
const toTiming = (timing: number | null | undefined) => typeof timing !== 'number' ? NOT_KNOWN : timing >= WHOLE ? IN_TIME : OUT_OF_TIME;

// Only what was heard is certain. Two files can have the same name, and the video can be another one than its name says.
const getFit = (release: number, timing: number): Fit => {
    if (timing !== NOT_KNOWN) return timing === IN_TIME ? 'certain' : 'off';
    return release <= SAME_SOURCE ? 'likely' : 'unknown';
};

const addonOf = ({ id, addonSubtitleId }: Subtitle) => addonSubtitleId && id.endsWith(`_${addonSubtitleId}`) ? id.slice(0, -addonSubtitleId.length - 1) : '';

// The same file, sent by two add-ons or twice by one.
const nameOfFile = (track: Subtitle, facts: SubtitleFacts) => {
    const number = /(?:\/|=)(?:file\/)?(\d{6,})(?:$|[/?&.])/.exec(track.fallbackUrl ?? track.url ?? '')?.[1];
    return [number && `n${number}`, facts.name?.includes(' ') ? `${facts.name}|${facts.hearing}|${track.marks?.subtitleFileName ?? track.marks?.fileName ?? ''}` : undefined]
        .filter((name): name is string => typeof name === 'string');
};

const timingOf = (track: Subtitle, { timingGroup }: SubtitleFacts) => timingGroup === null ? null : `${addonOf(track)}|${timingGroup}`;

// The timing that most of the subtitles made for this very file have. An English one speaks that way for an Arabic one
// that says nothing about itself. One alone in another group is a wrong mark.
const findProvenTiming = (tracks: Subtitle[], getOwnRelease: (facts: SubtitleFacts) => number): string | null => {
    const found = new Map<string, number>();
    tracks.forEach((track) => {
        const facts = readSubtitle(track);
        const timing = timingOf(track, facts);
        if (timing !== null && getOwnRelease(facts) <= SAME_GROUP) found.set(timing, (found.get(timing) ?? 0) + 1);
    });
    const [first, second] = Array.from(found).sort((a, b) => b[1] - a[1]);
    // Two groups with as many prove nothing.
    return first === undefined || first[1] === second?.[1] ? null : first[0];
};

// The subtitles of one language from the best to the least, whatever add-ons they come from. What nobody said changes
// nothing, so a list without any marks keeps the order of its add-on. The order in which add-ons answer never counts.
const rankSubtitles = <Track extends Subtitle>(
    tracks: Track[],
    { film, installed, everything = tracks, checked = {}, wish = { hearing: false } }: Options,
): Ranked<Track>[] => {
    const named = readName(film.names);
    const said = readName([film.words]);
    const video = { ...named, family: named.family ?? said.family, service: named.service ?? said.service, edition: named.edition ?? said.edition };
    const about: Film = { ...film, season: film.season ?? video.season, episode: film.episode ?? video.episode };
    const getOwnRelease = (facts: SubtitleFacts) => getRelease(facts, video, film.fps ?? null);
    const provenTiming = findProvenTiming(everything, getOwnRelease);
    const order = new Map(installed.map((id, index) => [id, index]));
    const at = ({ id }: Track, index: number) => order.get(id) ?? installed.length + index;
    const sorted = tracks.map((track, index) => ({ track, at: at(track, index) })).sort((a, b) => a.at - b.at);

    // The first of every add-on, then the second of every add-on. An add-on puts its best ones first.
    const places = new Map<string, number>();
    const addons: string[] = [];
    const seen = new Set<string>();
    const all = sorted.map(({ track }) => {
        const facts = readSubtitle(track);
        const addon = addonOf(track);
        if (!addons.includes(addon)) addons.push(addon);
        const place = places.get(addon) ?? 0;
        const { isBroken, timing } = checked[track.id] ?? {};
        const own = getOwnRelease(facts);
        // Of two with the same mark, nine in ten are less than two seconds apart. That is as much as one source says.
        const isProven = provenTiming !== null && timingOf(track, facts) === provenTiming;
        const release = isProven && own !== OTHER_CUT ? Math.min(own, SAME_SOURCE) : own;
        const isPart = facts.forced || facts.half;
        const isUsable = !isBroken && !facts.tool && !isPart && !isOtherEpisode(facts, about);
        if (!facts.tool) places.set(addon, place + 1);
        return { track, facts, release, place, addon: addons.indexOf(addon), timing: toTiming(timing), isUsable, isCopy: false };
    });
    const byKeys = (keys: (one: typeof all[number]) => number[]) => (a: typeof all[number], b: typeof all[number]) => {
        const [first, second] = [keys(a), keys(b)];
        const different = first.findIndex((key, index) => key !== second[index]);
        return different < 0 ? 0 : first[different] - second[different];
    };
    const keys = ({ facts, release, place, addon, timing, isUsable }: typeof all[number]) => [
        Number(facts.tool),
        Number(!isUsable),
        // Bad words cannot be mended, and a wrong time can.
        Number(facts.machine),
        timing,
        toStep(release),
        Number(facts.hearing !== wish.hearing),
        facts.official ? 0 : facts.trusted ? 1 : 2,
        release,
        place,
        addon,
    ];
    all.sort(byKeys(keys));
    // The five on top are five different ones.
    for (const one of all) {
        const names = nameOfFile(one.track, one.facts);
        one.isCopy = names.some((name) => seen.has(name));
        names.forEach((name) => seen.add(name));
    }
    all.sort(byKeys((one) => [Number(one.facts.tool), Number(!one.isUsable), Number(one.isCopy), ...keys(one)]));
    return all.map(({ track, facts, release, timing, isUsable, isCopy }) => {
        const grade = facts.tool ? TOOL_GRADE : isUsable ? 20 * Number(facts.machine) + 5 * timing + toStep(release) : UNUSABLE_GRADE;
        const isLast = facts.tool || facts.forced || isOtherEpisode(facts, about);
        return { track, facts, release, grade, isGood: isUsable && !isCopy, isLast, fit: facts.tool ? null : isUsable ? getFit(release, timing) : 'unfit' };
    });
};

export { NOT_SAID, OTHER_CUT, OTHER_SOURCE, SAME_FILE, SAME_GROUP, SAME_SOURCE, UNUSABLE_GRADE };
export type { Checked, Film, Fit, Ranked, Wish };
export default rankSubtitles;
