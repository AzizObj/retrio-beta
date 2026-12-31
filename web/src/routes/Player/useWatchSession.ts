// Copyright (C) 2026 The Noir Authors

import type { PlaybackClock } from './playbackClock';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useLocation } from 'react-router';
import { useLiveRef } from 'stremio/common';
import { getPlaces } from 'stremio/common/WatchProgress';
import { getEpisodeLabel, parseRuntime } from 'stremio/common/format';
import { useCore } from 'stremio/core';
import { getStart, keepStart, restoreStart } from '../Details/Streams/openedSource';
import { createFreeSession, createWatchSession, type Details, type Library, type WatchSession } from './watchSession';

type Props = {
    clock: PlaybackClock,
    player: Player,
    // The video of the address.
    videoId: string | undefined,
    videoState: {
        manifest: { name: string } | null,
        loaded?: boolean,
        paused: boolean | null,
        time: number | null,
        duration: number | null,
    },
    // How big the file is that plays.
    fileSize: number | null,
    // A channel has no place to go on from.
    live: boolean,
    // Where the credits start, when the core knows it.
    outro: number | null,
    seeking: boolean,
    timeChanged: (time: number, duration: number | null, device: string) => void,
    seek: (time: number, duration: number, device: string) => void,
    pausedChanged: (paused: boolean) => void,
    nextVideo: () => void,
    videoParamsChanged: (videoParams: null) => void,
};

const getVideoId = ({ selected }: Player) => selected?.streamRequest?.path.id;

const getDetails = (player: Player, outro: number | null): Details => {
    const metaItem = player.metaItem?.type === 'Ready' ? player.metaItem.content : null;
    const videos = metaItem?.videos ?? [];
    const getVideo = (id: string | null | undefined) => videos.find((video) => video.id === id);
    const video = getVideo(getVideoId(player));
    const state = player.libraryItem?.state;
    return {
        item: state ?
            { videoId: state.video_id ?? null, time: state.timeOffset, lastWatched: Date.parse(state.lastWatched) || 0, watched: getVideo(state.video_id)?.watched ?? false }
            :
            null,
        label: video ? getEpisodeLabel(video) : null,
        watched: video?.watched ?? false,
        // It is the one of a normal episode, and says nothing about the specials.
        runtime: video?.season === 0 ? 0 : parseRuntime(metaItem?.runtime),
        outro,
        next: player.nextVideo ?
            {
                id: player.nextVideo.id,
                link: player.nextVideo.deepLinks.player,
                label: getEpisodeLabel(player.nextVideo),
                watched: getVideo(player.nextVideo.id)?.watched ?? false,
            }
            :
            null,
    };
};

// Keeps the place in the video, so that the person can go on from there later. The rules are in watchSession.ts.
const useWatchSession = ({ clock, player, videoId, videoState, fileSize, live, outro, seeking, timeChanged, seek, pausedChanged, nextVideo, videoParamsChanged }: Props): WatchSession => {
    const core = useCore();
    const { pathname, state } = useLocation();
    const { loaded, paused, duration } = videoState;
    const playerRef = useLiveRef(player);
    const deviceRef = useLiveRef(videoState.manifest?.name ?? '');
    // After a change of the address the core is on the new video already, while the old one plays on for a moment.
    const currentRef = useLiveRef(getVideoId(player) === videoId);

    const library = useMemo((): Library => {
        const whenCurrent = <T extends unknown[]>(command: (...args: T) => void) => (...args: T) => {
            if (currentRef.current) command(...args);
        };
        const seekInLibrary = (time: number, duration: number) => seek(time, duration, deviceRef.current);

        return {
            timeChanged: whenCurrent((time, duration) => timeChanged(time, duration, deviceRef.current)),
            seek: whenCurrent(seekInLibrary),
            restore: whenCurrent((time, duration) => {
                // This is no seek of the person, and without the video the core does not count it as one.
                videoParamsChanged(null);
                // The core takes the first one back when it saves it. It saves the second one when it closes the video.
                seekInLibrary(time, duration);
                seekInLibrary(time, duration);
            }),
            markAsWatched: whenCurrent(() => {
                const { metaItem } = playerRef.current;
                const video = metaItem?.type === 'Ready' ? metaItem.content.videos.find(({ id }) => id === getVideoId(playerRef.current)) : undefined;
                if (video) {
                    core.transport.dispatch({
                        action: 'Player',
                        args: { action: 'MarkVideoAsWatched', args: [{ id: video.id, released: video.released }, true] },
                    }, 'player');
                }
            }),
            goOn: whenCurrent(nextVideo),
            save: whenCurrent(pausedChanged),
        };
    }, []);

    const details = useMemo(() => getDetails(player, outro), [player, outro]);
    const session = useMemo(() => {
        const title = player.selected?.metaRequest?.path;
        const videoId = getVideoId(player);
        if (live || title === undefined || videoId === undefined) return createFreeSession(live, library);
        const link = `#${pathname}`;
        restoreStart(videoId, link, getPlaces(title.id)[videoId]?.link ?? null);
        return createWatchSession({ titleId: title.id, videoId, isFilm: title.type === 'movie', link, library, carried: typeof state?.time === 'number' ? state.time : 0, start: getStart(videoId, link) }, details);
    }, [player.selected, live]);
    const sessionRef = useLiveRef(session);
    useEffect(() => {
        const start = getStart(getVideoId(player), `#${pathname}`);
        if (start !== null) keepStart(start);
    }, [session]);

    useLayoutEffect(() => session.update(details), [session, details]);

    // The core closes the video after this.
    useLayoutEffect(() => {
        return () => sessionRef.current.settle();
    }, [videoId, pathname]);

    // The video of the session before plays on until the new one loads.
    const size = useLiveRef(fileSize);
    const loadedSession = useRef<WatchSession | null>(null);
    useEffect(() => {
        if (!loaded) loadedSession.current = session;
    }, [loaded, session]);

    useEffect(() => {
        if (!loaded || loadedSession.current !== session || seeking) return;
        const tick = () => {
            const time = clock.time();
            if (typeof time === 'number') session.tick(time, duration, size.current);
        };
        tick();
        return clock.subscribeTime(tick);
    }, [clock, duration, loaded, seeking, session, size]);

    useEffect(() => {
        if (paused && loadedSession.current === session) session.pause();
    }, [paused]);

    return session;
};

export default useWatchSession;
