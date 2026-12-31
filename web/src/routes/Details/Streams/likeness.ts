// Copyright (C) 2026 The Noir Authors

import type { Release, SeriesSource } from 'stremio/common/SourceChoice/seriesSource';
import { getQuality } from './quality';
import readSource from './readSource';
import { getPack } from './rightEpisode';

// How the app keeps in mind which source somebody took. Nothing of its link is in it.
const describeSource = (stream: Stream, addon: string | null): Release => ({
    addon,
    quality: getQuality(stream),
    release: readSource(stream).release,
    pack: getPack(stream),
});

// It says itself that somebody has to fetch it first, and that can take an hour.
const isSlow = (stream: Stream): boolean => readSource(stream).ready === false;
// One of these is still like it, and comes after all that are like it and play at once.
const SLOW = 6;

// How far a source is from the one that the person took for the series. Without the same picture it is not like it at all.
const UNLIKE = 2 * SLOW;
// Nobody took anything, so no source is further than another one.
const ANY = 0;

const getSteps = ({ addon, quality, release, pack }: Release, chosen: Release): number => {
    if (quality !== chosen.quality) return UNLIKE;
    const isSameAddon = addon !== null && addon === chosen.addon;
    if (pack !== null && pack === chosen.pack) return isSameAddon ? 0 : 1;
    // Nobody can say what is like a source that said nothing about itself, except its add-on.
    if (quality === null) return isSameAddon ? 4 : UNLIKE;
    if (release !== null && release === chosen.release) return isSameAddon ? 2 : 3;
    return isSameAddon ? 4 : 5;
};

// Zero for one that is all that could be read of the chosen one, so nothing can be nearer.
const getUnlikeness = (stream: Stream, addon: string | null, chosen: Release): number => {
    const steps = getSteps(describeSource(stream, addon), chosen);
    const nearest = steps === getSteps(chosen, chosen) ? 0 : steps;
    return Math.min(nearest + (isSlow(stream) ? SLOW : 0), UNLIKE);
};

const isLeft = (stream: Stream, chosen: SeriesSource | null): boolean => {
    const pack = chosen !== null && chosen.left.length > 0 ? getPack(stream) : null;
    return pack !== null && chosen !== null && chosen.left.includes(pack);
};

const isOfSameRelease = (one: Stream, other: Stream): boolean => {
    if (getQuality(one) !== getQuality(other)) return false;
    const [group, otherGroup] = [one, other].map(({ behaviorHints }) => behaviorHints?.bingeGroup);
    if (group && group === otherGroup) return true;
    const pack = getPack(one);
    return pack !== null && pack === getPack(other);
};

export { ANY, UNLIKE, describeSource, getUnlikeness, isLeft, isOfSameRelease, isSlow };
