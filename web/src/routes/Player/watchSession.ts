// Copyright (C) 2026 The Noir Authors

import {
    GLANCE,
    NO_PLACE,
    estimateCredits,
    forgetPlace,
    getLibraryDuration,
    getPlaces,
    getStartTime,
    hasEnded,
    isNearlyOver,
    isNotice,
    isOver,
    savePlace,
    type Place,
} from 'stremio/common/WatchProgress';

const SAVE_EVERY = 5000;

// The player never knows the duration of a clip under half a minute, and a few long videos have none either. It takes
// this long to tell them apart.
const DURATION_WAIT = 35 * 1000;

// A longer step from one second to the next is a jump, so it was not watched.
const LONGEST_STEP = 2000;

// The player reports its time once a second, so the time from before a jump can arrive after it. For this long a time
// that is this far from where the jump went is taken for that.
const JUMP_WAIT = 3000;
const FAR_FROM_JUMP = 10 * 1000;

// The title in the library. It has one place, and the core moves it on when a video is closed in its credits.
export type Library = {
    // Puts the title on this video. The place only goes forward here.
    timeChanged: (time: number, duration: number) => void,
    // Changes the place, and leaves the title on the episode that it has.
    seek: (time: number, duration: number) => void,
    // Gives the title its place in another episode back. The core takes it away when a video is opened.
    restore: (time: number, duration: number) => void,
    markAsWatched: () => void,
    // The person is done with this video and goes on to the next one.
    goOn: () => void,
    // Saves the title now. The core does it by itself only every three minutes.
    save: (paused: boolean) => void,
};

// What the core knows by now.
export type Details = {
    // The episode that the title is on. Null until the core knows the title.
    item: { videoId: string | null, time: number, lastWatched?: number, watched: boolean } | null,
    label: string | null,
    watched: boolean,
    // How long the video should be. 0 when nobody knows.
    runtime: number,
    // The start of the credits. Only a few videos have it.
    outro: number | null,
    next: { id: string, link: string | null, label: string | null, watched: boolean } | null,
};

export type WatchSession = {
    startTime: number,
    // The minute that somebody can go on from, when this source began again because the one before it can be another episode.
    // 0 when there is none.
    offeredTime: number,
    getTime: () => number,
    // False before the first second, and for a source that only has a notice.
    hasPlayed: () => boolean,
    // They saw it to the end, or to the credits.
    isDone: () => boolean,
    update: (details: Details) => void,
    tick: (time: number, duration: number | null, size?: number | null) => void,
    seek: (time: number, duration: number | null) => void,
    pause: () => void,
    // The video ended, or the person goes on to the next one. Says whether they are done with this one: a source that
    // broke in the middle ends too.
    goOn: (ended: boolean) => boolean,
    // Comes right before the core closes the video or opens another one.
    settle: () => void,
};

type Options = {
    titleId: string,
    videoId: string,
    isFilm: boolean,
    link: string,
    library: Library,
    // Where the source before this one stopped, when the player itself goes on with another one.
    carried?: number,
    // How whoever chose the source wants to begin with it. Null when nobody said it.
    start?: { isChecked: boolean, leaves: { link: string | null } | null, offersPlace: boolean } | null,
};

// Follows one video from the first second to the last: keeps its place on this device, and tells the library.
const createWatchSession = ({ titleId, videoId, isFilm, link, library, carried = 0, start = null }: Options, firstDetails: Details): WatchSession => {
    const saved = getPlaces(titleId)[videoId];
    // Only the first moments of an episode are not saved, so everything after them is in the place already.
    const unsaved = carried < GLANCE ? carried : 0;

    let details = firstDetails;
    // The title is on this video, so the place counts.
    let counts = details.item?.videoId === videoId;
    const savedTime = getStartTime(saved, counts ? details.item?.time ?? 0 : 0, counts ? details.item?.lastWatched ?? 0 : 0, isFilm);
    // The place came from a source that can be another episode. It stays saved until the person is in the middle of this one,
    // because whoever only looks at it may still want the old one.
    const left = start?.leaves ?? null;
    let isHeld = savedTime > 0 && left !== null && (saved?.link ?? null) === left.link && link !== left.link;
    let place: Place = {
        ...NO_PLACE,
        ...saved,
        time: Math.max(unsaved, isHeld ? 0 : savedTime),
        link,
        size: saved?.link === link ? saved.size : null,
        checked: start?.isChecked ?? (saved?.link === link && saved.checked),
        // What an old place says of its film stays as it is until somebody has looked at it.
        judged: Boolean(start) || saved?.link !== link || saved.judged,
    };
    const offeredTime = isHeld && start?.offersPlace === true && savedTime >= GLANCE && !isOver({ ...NO_PLACE, ...saved, time: savedTime }) ? savedTime : 0;
    // The library is still at the place that this one leaves, and that is no other device that went on.
    let reached = isHeld ? Math.max(savedTime, counts ? details.item?.time ?? 0 : 0) : 0;
    let finished = false;
    let firstTime: number | null = null;
    let watchedTime = 0;
    // Null until the video plays.
    let lastTime: number | null = null;
    let savedAt = 0;
    let jump: { target: number, at: number } | null = null;

    const startTime = place.time;

    // The other episode that the person is in the middle of, or that comes next for them.
    const getUnfinished = (): Place | null => {
        const { item } = details;
        if (item === null || item.videoId === null || item.videoId === videoId) return null;
        const other = getPlaces(titleId)[item.videoId] ?? NO_PLACE;
        const isFinished = other.time > 0 ? isOver(other) : other.watched || item.watched;
        return isFinished ? null : other;
    };

    const isIgnored = (duration: number) => finished || isNotice(duration, Math.max(saved?.duration ?? 0, details.runtime));

    // This one is what they watch, so its place takes the one of the old source.
    const letGo = () => {
        if (!isHeld) return;
        isHeld = false;
        // The library can have come after the session began.
        if (details.item?.videoId === videoId) {
            counts = true;
            reached = Math.max(reached, details.item.time);
        }
        if (counts && place.duration > 0) library.seek(place.time, place.duration);
    };

    const takeOver = (paused: boolean) => {
        counts = true;
        const libraryIsAhead = details.item?.videoId === videoId && details.item.time > place.time;
        if (!libraryIsAhead) library.timeChanged(place.time, getLibraryDuration(place, isOver(place)));
        library.save(paused);
    };

    // The library has the same place only after a pause and at the end.
    const save = (inLibrary: boolean) => {
        // Nobody comes back for the first seconds of an episode that they only looked at.
        if (isHeld || lastTime === null || (!counts && place.time < GLANCE)) return;
        savedAt = performance.now();
        if (inLibrary) reached = 0;
        if (finished && isFilm) {
            forgetPlace(titleId, videoId);
        } else {
            savePlace(titleId, videoId, { ...place, time: finished ? 0 : place.time, updated: Date.now(), reached });
        }
    };

    // The library moves on when the core closes the video, and then the next episode opens right from the home page.
    const complete = () => {
        const { next } = details;
        // This is also what makes the library move on, so an episode that the person saw before needs it too.
        if (!isFilm) library.markAsWatched();
        place = { ...place, watched: true };

        const nextPlace = next !== null ? getPlaces(titleId)[next.id] ?? NO_PLACE : null;
        if (next !== null && nextPlace?.time === 0) {
            const link = next.link ?? nextPlace.link;
            savePlace(titleId, next.id, { ...nextPlace, link, checked: link === nextPlace.link && nextPlace.checked, size: null, label: next.label, watched: next.watched, updated: Date.now() });
        }
    };

    // Whoever goes on with this episode is done with the ones that they left in the credits.
    const finishOthers = () => {
        Object.entries(getPlaces(titleId))
            .filter(([id, other]) => id !== videoId && isOver(other))
            .forEach(([id, other]) => savePlace(titleId, id, { ...other, time: 0 }));
    };

    return {
        startTime,
        offeredTime,
        getTime: () => place.time,
        hasPlayed: () => lastTime !== null,
        isDone: () => finished || isOver(place),
        update: (nextDetails) => {
            details = nextDetails;
        },
        tick: (time, duration, size = null) => {
            if (jump !== null) {
                // It would take the person back to where they jumped from.
                if (Math.abs(time - jump.target) > FAR_FROM_JUMP && performance.now() - jump.at < JUMP_WAIT) return;
                jump = null;
            }
            firstTime ??= time;
            if (duration === null && Math.abs(time - firstTime) < DURATION_WAIT) return;

            const knownDuration = duration ?? place.duration;
            if (isIgnored(knownDuration)) return;

            watchedTime += lastTime === null ? 0 : Math.max(0, Math.min(time - lastTime, LONGEST_STEP));
            lastTime = time;
            reached = Math.max(reached, time);
            place = {
                ...place,
                // Only the person goes back. A source that starts from zero again does not.
                time: Math.max(time, place.time),
                duration: knownDuration,
                credits: details.outro ?? estimateCredits(knownDuration, isFilm),
                size: size ?? place.size,
                label: details.label ?? place.label,
                watched: details.watched,
            };

            if (watchedTime >= GLANCE) letGo();
            if (isHeld) return;

            // A short look at another episode does not take the title away from the one that they are watching.
            if (!counts && (watchedTime >= GLANCE || getUnfinished() === null)) takeOver(false);
            if (counts && place.duration > 0) library.timeChanged(time, place.duration);
            if (performance.now() - savedAt >= SAVE_EVERY) save(false);
            if (watchedTime >= GLANCE) finishOthers();
        },
        seek: (time, duration) => {
            const knownDuration = duration ?? place.duration;
            if (isIgnored(knownDuration)) return;

            reached = Math.max(reached, place.time, time);
            place = { ...place, time, duration: knownDuration };
            lastTime = time;
            jump = { target: time, at: performance.now() };
            // Whoever looks for their place has found it here.
            if (isHeld) letGo();
            else if (counts && knownDuration > 0) library.seek(time, knownDuration);
            save(false);
        },
        // The player tells the core about a pause, and then the library is saved too.
        pause: () => save(true),
        goOn: (ended) => {
            const done = ended ? hasEnded(lastTime, place.duration) : isNearlyOver(place);
            if (done) {
                letGo();
                if (!counts) takeOver(false);
                complete();
                finished = true;
                save(true);
                if (details.next !== null) library.goOn();
            }
            return done;
        },
        settle: () => {
            const isLookedAt = isHeld;
            if (isHeld && saved !== undefined) place = { ...saved, time: savedTime };
            const unfinished = counts ? null : getUnfinished();
            if (unfinished !== null) {
                save(true);
                if (getPlaces(titleId)[details.item?.videoId ?? ''] !== undefined) {
                    const duration = unfinished.duration || place.duration;
                    library.restore(Math.max(1, unfinished.time), getLibraryDuration({ time: unfinished.time, duration }, false));
                }
                return;
            }

            // A source that does not play is still the episode to go on with.
            if (!counts || lastTime === null) takeOver(true);
            if (lastTime === null || isLookedAt) return;

            const over = finished || isOver(place);
            if (over && !finished) {
                complete();
                finished = details.outro !== null;
            }
            const duration = getLibraryDuration(place, over);
            if (duration !== place.duration) library.timeChanged(place.time + 1, duration);
            save(true);
            library.save(true);
        },
    };
};

// Follows a channel, or a link without a title. They have no place to keep, but the core wants to know the time.
const createFreeSession = (live: boolean, library: Library): WatchSession => {
    let lastTime: number | null = null;
    let duration = 0;

    const follow = (time: number, knownDuration: number | null) => {
        lastTime = time;
        duration = knownDuration ?? 0;
    };

    return {
        startTime: 0,
        offeredTime: 0,
        getTime: () => live ? 0 : lastTime ?? 0,
        hasPlayed: () => lastTime !== null,
        isDone: () => false,
        update: () => undefined,
        tick: (time, knownDuration) => {
            follow(time, knownDuration);
            library.timeChanged(time, duration);
        },
        seek: (time, knownDuration) => {
            follow(time, knownDuration);
            library.seek(time, duration);
        },
        pause: () => undefined,
        goOn: () => hasEnded(lastTime, duration),
        settle: () => undefined,
    };
};

export { createFreeSession, createWatchSession };
