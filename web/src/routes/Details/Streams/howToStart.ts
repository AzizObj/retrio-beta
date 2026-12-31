// Copyright (C) 2026 The Noir Authors

import type { Place } from 'stremio/common/WatchProgress';
import type { Start } from './openedSource';
import { DOUBTFUL, WRONG, isSamePlace } from './rightEpisode';
import type { Scales } from './weigh';

type Options = {
    // The source that plays now.
    stream: Stream,
    // The one of the saved place. Null when nobody has started the video, or when nobody can read its link.
    old: Stream | null,
    place: Place,
    // The person took it by hand, or it was checked before.
    isChecked: boolean,
    // The titles of the episodes are there, so the verdicts say something.
    isKnown: boolean,
    // Something that still comes can say that it is another episode.
    canChange: boolean,
    scales: Scales,
};

// How the player begins with a source: from the saved place, or from the first second when that place is of a source that can be
// another episode.
const getStart = ({ stream, old, place, isChecked, isKnown, canChange, scales }: Options): Start => {
    const verdict = scales.judgeSaved(stream);
    const before = old !== null && old !== stream ? scales.judgeSaved(old) : verdict;
    const isRight = verdict.grade < DOUBTFUL;
    return {
        isChecked: isChecked || isRight && isKnown && (verdict.sure || !canChange),
        leaves: isSamePlace(before, verdict) ? null : { link: place.link },
        // The minute of what is another episode for sure is worth nothing. A place without a link came from another device, and nobody
        // knows what played there.
        offersPlace: before.grade < WRONG || place.link === null,
        note: isRight || isChecked ? null : verdict.note,
    };
};

export { getStart };
