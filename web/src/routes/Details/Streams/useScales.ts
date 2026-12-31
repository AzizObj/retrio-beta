// Copyright (C) 2026 The Noir Authors

import { useMemo } from 'react';
import { useProfile } from 'stremio/common';
import useEpisodeTitles from 'stremio/common/Films/episodeTitles';
import useSeriesSource from 'stremio/common/SourceChoice/useSeriesSource';
import { hasEpisodes } from './rightEpisode';
import { readFilm } from './rightFilm';
import weigh, { type Scales } from './weigh';

// What every source of the page is worth for its episode or its film. The titles that the files have can still be on their way, and until
// they are there nobody knows which file is the right one.
const useScales = (metaItem: MetaItemMetaDetails | null, videoId: string | null, streams: MetaDetails['streams']): { scales: Scales, isWeighing: boolean } => {
    const { settings: { interfaceLanguage } } = useProfile();
    const { episodes, isWaiting } = useEpisodeTitles(metaItem !== null && hasEpisodes(metaItem.type) ? metaItem : null, interfaceLanguage);
    const chosen = useSeriesSource(metaItem?.id);
    const film = useMemo(() => readFilm(metaItem), [metaItem]);
    const scales = useMemo(() => weigh(streams, {
        video: episodes.find(({ id }) => id === videoId) ?? null,
        videos: episodes,
        film,
        chosen,
    }), [streams, episodes, videoId, film, chosen]);
    return { scales, isWeighing: isWaiting && videoId !== null };
};

export default useScales;
