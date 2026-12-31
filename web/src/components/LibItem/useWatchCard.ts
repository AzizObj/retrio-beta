// Copyright (C) 2026 The Noir Authors

import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { rememberName } from 'stremio/common/filmNames';
import { formatShortTimeLeft, translateEpisodeLabel } from 'stremio/common/format';
import { getCardPlace, usePlaces } from 'stremio/common/WatchProgress';

type Title = {
    name?: string,
    progress?: number | null,
    state?: { videoId: string | null },
    deepLinks?: Partial<LibraryItemDeepLinks>,
};

const NO_EPISODES: NotificationItem[] = [];

// The line under the card breaks only between its two parts.
const keepTogether = (text: string) => text.replace(/ /g, '\u00a0');

const getOldest = (episodes: NotificationItem[]) => {
    return episodes.reduce((oldest, episode) => Date.parse(episode.videoReleased) < Date.parse(oldest.videoReleased) ? episode : oldest);
};

const useWatchCard = ({ name, progress, state, deepLinks }: Title, titleId: string, newEpisodes = NO_EPISODES) => {
    const { t } = useTranslation();
    const places = usePlaces(titleId);
    useEffect(() => rememberName(titleId, name), [titleId, name]);

    return useMemo(() => {
        // Somebody who saw everything comes back for the new episode.
        const newEpisode = !progress && newEpisodes.length > 0 ? getOldest(newEpisodes) : null;
        const videoId = newEpisode?.videoId ?? state?.videoId ?? null;
        const { label, percent, minutesLeft, link } = getCardPlace({ progress: progress ?? 0, videoId, link: deepLinks?.player ?? null }, places);

        const hint = newEpisode !== null ?
            t('WATCH_NEW_EPISODE')
            :
            minutesLeft !== null && (label === null || percent > 0) ?
                formatShortTimeLeft(minutesLeft, t)
                :
                label !== null && percent === 0 ? t('WATCH_NEXT_EPISODE') : null;

        return {
            caption: newEpisode !== null || progress ? [translateEpisodeLabel(label, t, 'EPISODE_ON_CARD'), hint].filter((part) => part !== null).map(keepTogether).join(' ·\u00a0') : null,
            percent,
            label,
            minutesLeft,
            place: videoId !== null ? places[videoId] ?? null : null,
            playerHref: link,
            newEpisodeHref: newEpisode !== null && deepLinks?.metaDetailsVideos ?
                `${deepLinks.metaDetailsVideos}/${encodeURIComponent(newEpisode.videoId)}`
                :
                null,
        };
    }, [progress, state?.videoId, deepLinks, newEpisodes, places, t]);
};

export default useWatchCard;
