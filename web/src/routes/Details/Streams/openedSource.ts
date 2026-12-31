// Copyright (C) 2026 The Noir Authors

import { getKey } from '../../Player/nextSource';
import type { Note } from './rightEpisode';
import { findSameFile } from './sameRelease';

// The source that somebody opened last, so the app can tell when they left it soon for another one. A link can hold a key
// of the person, so it stays in the memory and never reaches the disk.
type Opened = { videoId: string, stream: Stream, since: number };

// Whoever found something wrong with a source has gone by then.
const SOON = 5 * 60 * 1000;

let opened: Opened | null = null;

// Two sources that say nothing about themselves are not the same one.
const isSame = (one: Stream, other: Stream) => {
    const key = getKey(one);
    return key !== null && key === getKey(other);
};

const rememberOpened = (videoId: string, stream: Stream) => {
    // A new link to the same source is no new start.
    if (opened?.videoId === videoId && isSame(opened.stream, stream)) return;
    opened = { videoId, stream, since: performance.now() };
};

const getOpenedSoon = (videoId: string): Stream | null => {
    return opened !== null && opened.videoId === videoId && performance.now() - opened.since < SOON ? opened.stream : null;
};

// What somebody took by hand counts from the moment it plays. One that never does would come back with every episode.
let picked: { videoId: string, stream: Stream, keep: () => void } | null = null;

const rememberPicked = (videoId: string, stream: Stream, keep: () => void) => {
    picked = { videoId, stream, keep };
};

const keepPicked = (videoId: string, stream: Stream) => {
    if (picked === null || picked.videoId !== videoId) return;
    const { stream: wanted, keep } = picked;
    picked = null;
    // The app had to go on with another one. A new link to the same file is none.
    if (wanted === stream || isSame(wanted, stream) || findSameFile(wanted, [stream]) !== null) keep();
};

// How the player begins with a source, from whoever chose it.
export type Start = {
    // It is the right episode for sure, or the person took it by hand.
    isChecked: boolean,
    // The saved place, by its link, when its minute says nothing about this source: that one can be another episode. Null when
    // the place counts.
    leaves: { link: string | null } | null,
    // The place can still be right, so the player offers it.
    offersPlace: boolean,
    // What the person has to know, because nobody has a better source.
    note: Note | null,
};

// It is about one link, so nothing that plays later begins like it. Whoever does not know the link leaves it to the player.
let start: { videoId: string, link: string | null, how: Start } | null = null;

// Null when nobody has anything to say about it.
const rememberStart = (videoId: string, how: Start | null, link: string | null = null) => {
    start = how !== null ? { videoId, link, how } : null;
};

const getStart = (videoId: string | null | undefined, link: string): Start | null => {
    if (start === null || start.videoId !== videoId) return null;
    start.link ??= link;
    return start.link === link ? start.how : null;
};

// The page can load again under the player. The window still knows then how the source began, but never by its link.
type KeptStart = Omit<Start, 'leaves'> & { leavesPlace: boolean };

const readKept = (): { link: string, how: KeptStart } | null => {
    const how = typeof window === 'object' ? window.history?.state?.usr?.start : undefined;
    return typeof how?.leavesPlace === 'boolean' ? { link: window.location.hash.split('?')[0], how } : null;
};

let kept = readKept();

const keepStart = ({ leaves, ...how }: Start) => {
    const { state } = window.history;
    window.history.replaceState({ ...state, usr: { ...state?.usr, start: { ...how, leavesPlace: leaves !== null } } }, '');
};

// The link of the saved place is the one that the source left, as long as nobody is in the middle of the new one.
const restoreStart = (videoId: string, link: string, savedLink: string | null) => {
    if (kept === null) return;
    const { link: keptLink, how: { leavesPlace, ...how } } = kept;
    kept = null;
    if (keptLink === link) rememberStart(videoId, { ...how, leaves: leavesPlace ? { link: savedLink } : null }, link);
};

// All that stopped or did not open since the person chose. A link can hold a key of the person, and what goes with an address is
// written down with it, so this stays in the memory.
let tried: { videoId: string, keys: string[] } | null = null;

const NONE: string[] = [];

const rememberTried = (videoId: string, keys: string[]) => {
    tried = { videoId, keys };
};

const getTried = (videoId: string | undefined): string[] => tried !== null && tried.videoId === videoId ? tried.keys : NONE;

// Somebody else uses the app now.
const forgetSources = () => {
    opened = null;
    picked = null;
    start = null;
    tried = null;
};

export { forgetSources, getOpenedSoon, getStart, getTried, keepPicked, keepStart, rememberOpened, rememberPicked, rememberStart, rememberTried, restoreStart };
