// Copyright (C) 2026 The Noir Authors

import { isKeptLink, useKeptLinks } from 'stremio/common/Downloads';
import usePreparedFilm from 'stremio/common/usePreparedFilm';
import { usePlaces } from 'stremio/common/WatchProgress';

// The link that plays at once: the film from this computer, or the saved link of the one that the person is in the middle
// of, when the shell has it ready.
const useReadyLink = (titleId: string | undefined, videoId: string | undefined, isAllowed: boolean): string | null => {
    const place = usePlaces(titleId)[videoId ?? ''];
    const kept = useKeptLinks(titleId)[videoId ?? ''] ?? null;
    const isStarted = place !== undefined && place.time > 0 && !isKeptLink(place.link);
    const isReady = usePreparedFilm(isAllowed && isStarted && kept === null ? place : null);
    return kept ?? (isReady ? place.link : null);
};

export default useReadyLink;
