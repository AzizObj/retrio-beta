// Copyright (C) 2026 The Noir Authors

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { getKnownArt, getKnownEpisode, getKnownName, rememberName } from 'stremio/common/filmNames';
import { useNameplate } from 'stremio/common/Films';
import { getEpisodeParts } from 'stremio/common/format';

// The core gives one line, "Name - Episode (1x1)". The player has a line for the name and one for the episode.
// While the core knows no name it gives the text of the source. Only a link that somebody opened by itself has no
// other name than that. The line leaves the app, for other screens and programs, so it keeps the name that everybody knows.
const usePlayerHeading = ({ title, metaItem, selected }: Player) => {
    const { t } = useTranslation();
    const meta = metaItem?.type === 'Ready' ? metaItem.content : null;
    const id = selected?.metaRequest?.path.id;
    const videoId = selected?.streamRequest?.path.id;
    const known = getKnownName(id);
    // The name on the page before is the same while the player still loads, and so is its logo.
    const { name: shown, logo } = useNameplate(meta ?? { id, type: selected?.metaRequest?.path.type, name: known, logo: getKnownArt(id)?.logo });

    return useMemo(() => {
        if (meta === null) {
            const episode = getKnownEpisode(videoId);
            return id || videoId ? { title: shown, subtitle: episode !== null ? getEpisodeParts(episode, t) : [], line: known ?? '', logo } : { title: title ?? '', subtitle: [], line: title ?? '', logo: null };
        }

        rememberName(id, meta.name);
        const video = meta.behaviorHints.defaultVideoId === null ? meta.videos.find((video) => video.id === videoId) : undefined;
        return video !== undefined ?
            { title: shown, subtitle: getEpisodeParts(video, t), line: title ?? meta.name, logo }
            :
            { title: shown, subtitle: [], line: meta.name, logo };
    }, [title, meta, id, videoId, known, shown, logo, t]);
};

export default usePlayerHeading;
