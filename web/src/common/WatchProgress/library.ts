// Copyright (C) 2026 The Noir Authors

import { getEpisodeLabel } from 'stremio/common/format';
import { NO_PLACE, type Place, type Places } from './places';
import { estimateCredits, getLibraryDuration, getMinutesLeft, getPercent, getStartTime, isAccountNewer } from './rules';

type Title = {
    isFilm: boolean,
    videos: Pick<Video, 'id' | 'season' | 'episode' | 'watched'>[],
    state: Pick<LibraryItemState, 'video_id' | 'timeOffset' | 'duration' | 'lastWatched'>,
};

// The place that another device has left in the library, or null when the one of this device is right.
const getNewPlace = (place: Place | undefined, { isFilm, videos, state }: Title): Place | null => {
    const { timeOffset: time, duration } = state;
    const updated = Date.parse(state.lastWatched) || 0;
    const isNewer = isAccountNewer(place, updated);
    // The title was on another episode before. Only a film that has no time is over.
    const isOnlyOpened = !isFilm && getStartTime(undefined, time) === 0;
    if (!isNewer || isOnlyOpened || time === (place?.time ?? 0)) return null;

    const video = videos.find(({ id }) => id === state.video_id);
    return {
        ...NO_PLACE,
        ...place,
        time,
        duration,
        credits: estimateCredits(duration, isFilm),
        updated,
        label: video ? getEpisodeLabel(video) : null,
        watched: video?.watched ?? false,
        reached: 0,
    };
};

// Brings the places of a title up to date, after somebody went on with it on another device or marked its episodes.
// The same object comes back when there is nothing new.
const followLibrary = (places: Places, title: Title): Places => {
    const { videos, state: { video_id: currentId } } = title;
    const newPlace = currentId ? getNewPlace(places[currentId], title) : null;
    const finished = videos.filter(({ id, watched }) => watched && id !== currentId && places[id]?.time > 0 && !places[id].watched);

    return newPlace === null && finished.length === 0 ? places : {
        ...places,
        ...(newPlace !== null ? { [currentId]: newPlace } : null),
        ...Object.fromEntries(finished.map(({ id }) => [id, { ...places[id], time: 0, watched: true }])),
    };
};

type Card = {
    progress: number,
    videoId: string | null,
    // The player with the source that this device played last.
    link: string | null,
};

// "tt0388629:1:5" is the fifth episode, also when nobody played it here.
const getLabelOfId = (videoId: string): string | null => {
    const [, season, episode] = /:(\d+):(\d+)$/.exec(videoId) ?? [];
    return season !== undefined ? getEpisodeLabel({ season: Number(season), episode: Number(episode) }) : null;
};

// The library gives an episode that comes next its first millisecond, so that the title stays in the row.
const NOT_STARTED = 0.1;

// Where a title goes on when the person presses its card. The library only sends a percentage there.
const getCardPlace = ({ progress, videoId, link }: Card, places: Places) => {
    const place = videoId !== null ? places[videoId] : undefined;
    const label = place?.label ?? (videoId !== null ? getLabelOfId(videoId) : null);
    if (place === undefined) return { label, percent: progress >= NOT_STARTED ? progress : 0, minutesLeft: null, link };

    // This device gives every place to the library, so a card with another time shows the one of another device.
    const libraryTime = progress / 100 * getLibraryDuration(place, false);
    const current = { time: getStartTime({ ...place, reached: 0 }, libraryTime), duration: place.duration };
    return { label, percent: getPercent(current), minutesLeft: getMinutesLeft(current), link: link ?? place.link };
};

export { followLibrary, getCardPlace };
