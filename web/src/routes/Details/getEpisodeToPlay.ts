// Copyright (C) 2026 The Noir Authors

import type { Places } from 'stremio/common/WatchProgress';

// The episode that the title is on, or the next one when that one is finished. A new title starts with the first one.
// The episodes are in order, and the specials (season 0) come last.
const getEpisodeToPlay = (videos: Video[], currentId: string | null | undefined, places: Places): Video | null => {
    const index = videos.findIndex(({ id }) => id === currentId);
    const current = index !== -1 ? videos[index] : null;
    if (current !== null && (!current.watched || places[current.id]?.time > 0)) return current;

    return videos
        .slice(index + 1)
        .filter(({ season }) => typeof season === 'number' && (season !== 0 || current?.season === 0))
        .find(({ upcoming, watched }) => !upcoming && !watched) ?? null;
};

const isEpisode = ({ season, episode }: Video) => typeof season === 'number' && season > 0 && typeof episode === 'number';

// The episode a series opens on: the one it is on, or the next one, or its first episode when it is all watched.
// A title whose videos are not episodes, or none of them out yet, has no such episode.
export const getOpeningEpisode = (videos: Video[], currentId: string | null | undefined, places: Places): Video | null => {
    const next = getEpisodeToPlay(videos, currentId, places);
    if (next !== null && isEpisode(next) && !next.upcoming) return next;

    return videos.find((video) => isEpisode(video) && !video.upcoming) ?? null;
};

export default getEpisodeToPlay;
