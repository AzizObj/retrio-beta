// Copyright (C) 2026 The Noir Authors

import type { SeriesSource } from 'stremio/common/SourceChoice/seriesSource';
import { ANY, UNLIKE, getUnlikeness, isLeft, isOfSameRelease, isSlow } from './likeness';
import { FINE, judge, type Episode, type Verdict } from './rightEpisode';
import judgeFilm, { type Film } from './rightFilm';
import { findSameFile, findSameTorrent } from './sameRelease';

// What a source is worth before anybody looks at its picture: whether it is the right episode or the right film, and how far it
// is from what the person took by hand for the series.
export type Worth = Verdict & {
    unlikeness: number,
};

export type Scales = {
    getWorth: (stream: Stream) => Worth,
    // The same for a source that no add-on gave now, such as the one of a saved link.
    judgeSaved: (stream: Stream) => Verdict,
    // The person took a source for the series by hand, and this add-on gave it.
    isAwaited: (addon: Resource['addon']) => boolean,
    // Nothing of what the person took is like the others, so the picture alone decides.
    hasChosen: boolean,
    // Some file says which episode it is, so the others were held against something. Without this, every source seems right.
    hasCompared: boolean,
};

type Resource = { addon: { manifest: { id: string } }, content: MetaDetails['streams'][number]['content'] };

type Known = {
    // Null for a film, and for an episode that its series does not list.
    video: Episode | null,
    // All the episodes of the series.
    videos: readonly Episode[],
    // Null for an episode.
    film?: Film | null,
    chosen: SeriesSource | null,
    // What plays now, when the next episode is what is looked for. It is good, so more of the same release is good too.
    running?: Stream | null,
};

const ONLY_FINE: Worth = { ...FINE, unlikeness: ANY };

const NOTHING_KNOWN: Scales = { getWorth: () => ONLY_FINE, judgeSaved: () => FINE, isAwaited: () => false, hasChosen: false, hasCompared: false };

const weigh = (resources: readonly Resource[], { video, videos, film = null, chosen, running = null }: Known): Scales => {
    if (film === null && (video === null || videos.length < 2)) return NOTHING_KNOWN;
    const judgeAll = (streams: readonly Stream[]) => film !== null ? judgeFilm(streams, film) : judge(streams, video, videos);
    const given = resources.flatMap(({ addon, content }) => content.type === 'Ready' ?
        content.content.map((stream): [Stream, string] => [stream, addon.manifest.id])
        :
        []);
    const streams = given.map(([stream]) => stream);
    const verdicts = judgeAll(streams);
    const getDistance = (stream: Stream, addon: string) => {
        // What the person left soon comes after all that is as right as it is.
        if (isLeft(stream, chosen)) return UNLIKE + 1;
        if (chosen !== null) return getUnlikeness(stream, addon, chosen);
        return running === null || isOfSameRelease(running, stream) && !isSlow(stream) ? ANY : UNLIKE;
    };
    const worths = new Map(given.map(([stream, addon]): [Stream, Worth] =>
        // A website has the episode in its own way, and no file that could tell.
        [stream, { ...typeof stream.externalUrl !== 'string' && verdicts.get(stream) || FINE, unlikeness: getDistance(stream, addon) }]));
    return {
        getWorth: (stream) => worths.get(stream) ?? ONLY_FINE,
        judgeSaved: (stream) => {
            const known = verdicts.get(stream);
            if (known !== undefined) return known;
            // Many films have a file with the name "movie.mkv", and an episode has its number in it.
            const same = film !== null ? findSameTorrent(stream, streams) : findSameFile(stream, streams);
            return (same !== null ? verdicts.get(same) : judgeAll([...streams, stream]).get(stream)) ?? FINE;
        },
        isAwaited: ({ manifest }) => chosen !== null && chosen.addon === manifest.id,
        hasChosen: chosen !== null,
        hasCompared: Array.from(verdicts.values()).some(({ sure }) => sure),
    };
};

export { NOTHING_KNOWN };
export default weigh;
