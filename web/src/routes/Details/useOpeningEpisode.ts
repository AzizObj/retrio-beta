// Copyright (C) 2026 The Noir Authors

import { useLayoutEffect, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { toPath } from 'stremio-router';
import type { Places } from 'stremio/common/WatchProgress';
import { getOpeningEpisode } from './getEpisodeToPlay';

type Options = {
    // Only the page that opens on an episode, so not the list of all the episodes.
    enabled: boolean,
    metaItem: MetaItemMetaDetails | null,
    libraryItem: MetaDetails['libraryItem'],
    places: Places,
};

// A series opens on one of its episodes, so it looks like the page of every episode.
// Its place in the history stays the same: going back leaves the title.
// It is waiting while the title loads, or until the page of the episode comes.
const useOpeningEpisode = ({ enabled, metaItem, libraryItem, places }: Options): boolean => {
    const location = useLocation();
    const navigate = useNavigate();

    const episode = useMemo(() => {
        return enabled && metaItem !== null ? getOpeningEpisode(metaItem.videos, libraryItem?.state.video_id, places) : null;
    }, [enabled, metaItem, libraryItem, places]);

    // Before the page is painted, so the series page does not show for a moment.
    const href = episode?.deepLinks.metaDetailsStreams ?? null;
    useLayoutEffect(() => {
        if (href !== null) {
            navigate(toPath(href), { replace: true, state: location.state });
        }
    }, [href, navigate, location.state]);

    return enabled && (metaItem === null || href !== null);
};

export default useOpeningEpisode;
