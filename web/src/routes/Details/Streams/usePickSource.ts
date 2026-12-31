// Copyright (C) 2026 The Noir Authors

import { useCallback } from 'react';
import { useLiveRef, useProfile } from 'stremio/common';
import { rememberSeriesSource } from 'stremio/common/SourceChoice/seriesSource';
import { NO_PLACE, type Places } from 'stremio/common/WatchProgress';
import { isBroken } from './brokenSources';
import { getStart } from './howToStart';
import { describeSource } from './likeness';
import { getOpenedSoon, rememberPicked, rememberStart } from './openedSource';
import { canBeAnother, getPack, hasEpisodes } from './rightEpisode';
import type { Scales } from './weigh';

type Props = {
    metaItem: MetaItemMetaDetails | null,
    // The film or the episode whose sources the list shows.
    videoId: string | null,
    streams: MetaDetails['streams'],
    places: Places,
    // The source of the saved place.
    saved: Stream | null,
    scales: Scales,
};

// Whoever takes a source of an episode by hand gets the same one for the rest of the series.
const usePickSource = ({ metaItem, videoId, streams, places, saved, scales }: Props) => {
    const { settings: { playerType } } = useProfile();
    const live = useLiveRef({ metaItem, videoId, streams, places, saved, scales, playerType });
    return useCallback((stream: Stream) => {
        const { metaItem, videoId, streams, places, saved, scales, playerType } = live.current;
        // A link to another app or website says nothing about what plays here.
        if (metaItem === null || videoId === null || !canBeAnother(metaItem.type) || typeof stream.externalUrl === 'string') return;
        const isEpisode = hasEpisodes(metaItem.type);
        // Nothing is kept for an episode that its series does not list.
        if (isEpisode && (metaItem.videos.length < 2 || !metaItem.videos.some(({ id }) => id === videoId))) return;
        // Whoever takes a doubtful one has read what the list says about it.
        rememberStart(videoId, getStart({ stream, old: saved, place: places[videoId] ?? NO_PLACE, isChecked: true, isKnown: true, canChange: false, scales }));
        if (!isEpisode) return;
        const resource = streams.find(({ content }) => content.type === 'Ready' && content.content.includes(stream));
        const before = getOpenedSoon(videoId);
        // One that stopped can be fine for every other episode.
        const left = before !== null && !isBroken(before) ? getPack(before) : null;
        const chosen = describeSource(stream, resource?.addon.manifest.id ?? null);
        const keep = () => rememberSeriesSource(metaItem.id, chosen, left !== chosen.pack ? left : null);
        // Another player never tells whether it plays.
        if (playerType !== null) keep();
        else rememberPicked(videoId, stream, keep);
    }, [live]);
};

export default usePickSource;
