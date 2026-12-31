// Copyright (C) 2026 The Noir Authors

import type { Place } from './places';

type Progress = Pick<Place, 'time' | 'duration'>;

const SECOND = 1000;
const MINUTE = 60 * SECOND;

// The clocks of two devices are never the same to the second, and this one saves its places every few seconds.
const CLOCK_DIFFERENCE = 60 * SECOND;

// Another device went on with the title after this one saved its place, or this device has none.
const isAccountNewer = (place: Place | undefined, accountUpdated: number): boolean => {
    return place === undefined || accountUpdated > place.updated + CLOCK_DIFFERENCE;
};

// Shorter than this is only a look at another episode.
const GLANCE = 30 * SECOND;

// The library and this device are never further apart than this after a video that was closed normally.
const SAME_PLACE = 5 * SECOND;

// The library takes the last tenth of every video for its credits, and moves on to the next episode there.
const LIBRARY_CREDITS = 0.9;

// But the last tenth of a long film is still the film, and the credits of an episode are short.
const LONGEST_CREDITS = { episode: 2.5 * MINUTE, film: 12 * MINUTE };

// Whoever goes on to the next episode from here has seen enough of this one.
const NEARLY_OVER = 0.8;

// A video that ends earlier than this broke.
const END_TOLERANCE = MINUTE;

// Some sources answer with a short clip that says why the video is not there.
const LONGEST_NOTICE = { duration: 2 * MINUTE, part: 0.25 };

const estimateCredits = (duration: number, isFilm: boolean): number | null => {
    const longest = isFilm ? LONGEST_CREDITS.film : LONGEST_CREDITS.episode;
    return duration > 0 ? duration - Math.min(duration * (1 - LIBRARY_CREDITS), longest) : null;
};

const isOver = ({ time, credits }: Pick<Place, 'time' | 'credits'>): boolean => credits !== null && time >= credits;

const isNearlyOver = (place: Progress & Pick<Place, 'credits'>): boolean => {
    return isOver(place) || (place.duration > 0 && place.time >= place.duration * NEARLY_OVER);
};

const hasEnded = (time: number | null, duration: number): boolean => time !== null && (duration === 0 || time + END_TOLERANCE >= duration);

const isNotice = (duration: number, expectedDuration: number): boolean => {
    return duration > 0 && duration < LONGEST_NOTICE.duration && duration < expectedDuration * LONGEST_NOTICE.part;
};

// The library knows nothing about credits, so the duration tells it what to do: stay on this video, or move on.
const getLibraryDuration = ({ time, duration }: Progress, over: boolean): number => {
    const limit = Math.round(time / LIBRARY_CREDITS);
    return over ? Math.max(1, Math.min(duration || Infinity, limit - SECOND)) : Math.max(duration, limit + SECOND);
};

// The library has no place, the one of this device, or the one of another device that went on or went back.
// A newer one always wins. Without the date of the library (0), only the two places tell.
// With no time, a newer film is over somewhere else, and a newer episode was only opened there.
const getStartTime = (place: Place | undefined, libraryTime: number, libraryUpdated = 0, isFilm = false): number => {
    const isNewer = place !== undefined && isAccountNewer(place, libraryUpdated);
    if (libraryTime < SECOND) return isNewer && isFilm ? 0 : place?.time ?? 0;
    if (isNewer) return libraryTime;
    const isOurs = place !== undefined && (libraryTime <= place.reached || Math.abs(libraryTime - place.time) <= SAME_PLACE);
    return isOurs ? place.time : libraryTime;
};

const getPercent = ({ time, duration }: Progress): number => duration > 0 ? Math.min(100, time / duration * 100) : 0;

const getMinutesLeft = ({ time, duration }: Progress): number | null => {
    return duration > 0 && time > 0 ? Math.max(1, Math.ceil((duration - time) / MINUTE)) : null;
};

export {
    GLANCE,
    estimateCredits,
    getLibraryDuration,
    getMinutesLeft,
    getPercent,
    getStartTime,
    hasEnded,
    isNearlyOver,
    isAccountNewer,
    isNotice,
    isOver,
};
