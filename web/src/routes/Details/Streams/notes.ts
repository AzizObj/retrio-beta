// Copyright (C) 2026 The Noir Authors

import type { Note } from './rightEpisode';

// What the person reads at a source that is not the episode or the film, or not all of it.
const NOTES: Record<Note, string> = {
    other: 'DETAILS_SOURCE_OTHER_EPISODE',
    maybe: 'DETAILS_SOURCE_MAYBE_OTHER',
    part: 'DETAILS_SOURCE_PART',
    later: 'DETAILS_SOURCE_LATER',
    otherFilm: 'DETAILS_SOURCE_OTHER_FILM',
    maybeFilm: 'DETAILS_SOURCE_MAYBE_OTHER_FILM',
    partFilm: 'DETAILS_SOURCE_PART_FILM',
    laterFilm: 'DETAILS_SOURCE_LATER_FILM',
};

export default NOTES;
