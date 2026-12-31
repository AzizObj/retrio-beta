// Copyright (C) 2026 The Noir Authors

import { isPart, nameRelease, readSubtitle, type Fit, type Ranked } from 'stremio/common/Subtitles';
import type { SubtitleTrack } from '../useSubtitles.types';

// What the menu says about a subtitle.
type Described = {
    track: SubtitleTrack,
    // Whether it comes with the talk, or what somebody has to know before that, as the name of a text. Null when nobody
    // knows: to say that of every second one would only be noise.
    title: string | null,
    // It is a part of the video.
    isInside: boolean,
    // Its name, and the part of it that others do not have: null when that is only the film again. An address can hold a
    // key of the viewer, so it is never one.
    name: string | null,
    release: string | null,
    // It also says the sounds, for who cannot hear them.
    hearing: boolean,
};

type Split = {
    best: Described[],
    others: Described[],
};

const MOST_BEST = 5;
const FITS: Record<Fit, string | null> = {
    certain: 'FILM_SUB_IN_TIME',
    likely: 'FILM_SUB_LIKELY',
    unknown: null,
    off: 'FILM_SUB_OFF',
    unfit: 'FILM_SUB_UNFIT',
};

// Whoever goes down the list meets no surer one below.
const ORDER: Fit[] = ['certain', 'likely', 'unknown', 'off', 'unfit'];

const isAddress = (text: string) => /^https?:|:\/\//i.test(text);

// "Charade (1963)": every subtitle of the film could say that.
const isOnlyFilm = (name: string) => /^[^()[\]]+\((?:19|20)\d\d\)$/.test(name.trim());

// What somebody has to know before anything else. A file of the viewer says nothing about its timing.
const getNotice = (isOwn: boolean, isPartOnly: boolean, isMachine: boolean) =>
    isOwn ? 'FILM_SUB_OWN' : isPartOnly ? 'FILM_SUB_PART' : isMachine ? 'FILM_SUB_MACHINE' : null;

// The subtitles of one language, the best first: a file of the viewer, then the ones inside the film, then the ones that
// were heard to be in time, then the ones of the source, and then whatever the add-ons have. The `kept` are the best ones that somebody looks at already.
const splitBest = (tracks: SubtitleTrack[], about: Map<string, Ranked<SubtitleTrack>>, kept: string[] = []): Split => {
    const all = tracks.map((track) => {
        const known = about.get(track.id);
        const facts = known?.facts ?? readSubtitle(track);
        const isOwn = track.local === true || track.origin === 'LOCAL';
        const isInside = track.embedded === true;
        const isGood = isInside ? !isPart(track) : known?.isGood ?? true;
        // One inside the video or from its source was made with it, and is not up for a comparison. What was heard counts
        // more than where one comes from.
        const heard = known?.fit ?? 'unknown';
        const fit = isInside ? 'certain' : track.exclusive === true && heard === 'unknown' ? 'likely' : heard;
        const notice = getNotice(isOwn, isPart(track), facts.machine);
        const title = notice ?? FITS[fit];
        const isOfSource = track.exclusive === true && ORDER.indexOf(fit) <= ORDER.indexOf('likely');
        const place = isOwn ? 0 : isInside ? 1 : notice === null && fit === 'certain' ? 2 : isOfSource ? 3 : 4;
        const name = facts.title === null || isAddress(facts.title) ? null : facts.title;
        const release = name === null || isOnlyFilm(name) ? null : nameRelease(name) || null;
        return { described: { track, title, isInside, name, release, hearing: track.hearing === true || facts.hearing }, place, last: facts.tool ? 2 : facts.machine ? 1 : 0, fit: ORDER.indexOf(fit), isGood };
    });
    const sorted = [0, 1, 2, 3, 4].flatMap((place) => all.filter((one) => one.place === place));
    const stay = kept.flatMap((id) => sorted.filter(({ described }) => described.track.id === id));
    const isOff = (one: { fit: number }) => one.fit >= ORDER.indexOf('off');
    // One that is not in time is no good choice while there is another one, also when that one is a copy.
    const good = sorted.filter((one) => one.isGood && !stay.includes(one));
    const hasOther = sorted.some((one) => !isOff(one));
    const fresh = hasOther ? good.filter((one) => !isOff(one)) : good;
    const best = stay.concat(fresh).slice(0, MOST_BEST);
    const others = sorted.filter((one) => !best.includes(one)).sort((a, b) => a.place - b.place || a.last - b.last || a.fit - b.fit);
    return { best: best.map(({ described }) => described), others: others.map(({ described }) => described) };
};

export type { Described, Split };
export default splitBest;
