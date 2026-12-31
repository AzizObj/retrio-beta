// Copyright (C) 2026 The Noir Authors

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router';
import { useLiveRef, useProfile } from 'stremio/common';
import type { Titled } from 'stremio/common/Films/episodeTitles';
import useSeriesSource from 'stremio/common/SourceChoice/useSeriesSource';
import { getStreamSegment } from 'stremio/common/savedStreamLink';
import { useCore } from 'stremio/core';
import { isBroken } from '../Details/Streams/brokenSources';
import useRanking from '../Details/Streams/useRanking';
import { askForEpisode, chooseForEpisode, getPlayerLink, isSafe, without } from './nextEpisode';

type Props = {
    // The episode after this one. Null when none comes, or when it needs no source.
    nextVideo: Video | null,
    // All the episodes with the titles that files have, and whether these are still on their way.
    episodes: Titled[],
    isWaiting: boolean,
    selected: Player['selected'],
    // Where the player is: the title and the add-on that knows it.
    address: { metaTransportUrl?: string, type?: string, id?: string },
    // This one is near its end.
    isTime: boolean,
    // Somebody is in the middle of the next one already. Then its page goes on with the source that they had, or finds out that
    // it is another episode.
    isStarted: boolean,
};

type Link = {
    turn: string,
    link: string,
    // It is the right episode, as far as the names of the files tell.
    isChecked: boolean,
};

// An add-on can write a source in a way that the core cannot read, and the page would not show it either.
const MOST_TRIES = 10;

const subscribeToNetwork = (listener: () => void) => {
    window.addEventListener('online', listener);
    window.addEventListener('offline', listener);
    return () => {
        window.removeEventListener('online', listener);
        window.removeEventListener('offline', listener);
    };
};

// What the next episode opens with. Without it, its page has to choose.
const useNextSource = ({ nextVideo, episodes, isWaiting, selected, address, isTime, isStarted }: Props): Link | null => {
    const core = useCore();
    const { addons } = useProfile();
    const { state } = useLocation();
    const ranking = useRanking();
    const chosen = useSeriesSource(address.id);
    const [safe, setSafe] = useState<Link | null>(null);
    const [found, setFound] = useState<Link | null>(null);
    const videoId = nextVideo?.id ?? null;
    const known = nextVideo?.deepLinks.player ?? null;
    // Null as long as the titles are not there.
    const video = isWaiting ? null : episodes.find(({ id }) => id === videoId) ?? null;
    const base = selected?.streamRequest?.base;
    const addon = addons.find(({ transportUrl }) => transportUrl === base) ?? null;
    // The app itself had to take what plays now, so it says nothing about what the person wants.
    const isOther = state?.isOtherSource === true;
    // What was found counts for these two episodes, and for the source that the first one plays from.
    const turn = `${selected?.streamRequest?.path.id ?? ''} ${videoId ?? ''} ${isOther}`;
    const live = useLiveRef({ addons, address, chosen, episodes, ranking, selected, isOther });

    // Whoever goes on long before the end does not wait for anybody when the link at hand says that it is the right one.
    useEffect(() => {
        const segment = getStreamSegment(known);
        setSafe(null);
        if (segment === null || known === null || video === null || addon === null || isOther) return;
        let active = true;
        core.transport.decodeStream(segment).then((stream) => {
            if (active && stream !== null && !isBroken(stream) && isSafe(stream, addon, { video, videos: episodes, chosen })) setSafe({ turn, link: known, isChecked: true });
        }).catch((error) => console.error('The link of the next episode', error instanceof Error ? error.name : ''));
        return () => {
            active = false;
        };
    }, [core.transport, known, video, episodes, chosen, addon, isOther, turn]);

    // It stays when the viewer goes back a little.
    const [askedFor, setAskedFor] = useState<string | null>(null);
    useEffect(() => {
        if (isTime && !isStarted && video !== null) setAskedFor(turn);
    }, [isTime, isStarted, video, turn]);
    // Whoever comes back later gets a new link.
    useEffect(() => () => {
        setAskedFor(null);
        setFound(null);
    }, [turn]);

    // Somebody whose internet comes back in the last minutes still gets an answer.
    const isOnline = useSyncExternalStore(subscribeToNetwork, () => navigator.onLine);

    const isAsked = askedFor === turn;
    useEffect(() => {
        const { metaTransportUrl, type, id } = live.current.address;
        if (!isAsked || videoId === null || !metaTransportUrl || !type || !id || !isOnline) return;
        const stop = new AbortController();
        const choose = async () => {
            const resources = await askForEpisode(live.current.addons, type, videoId, stop.signal);
            const { chosen, episodes, ranking, selected, isOther } = live.current;
            const video = episodes.find(({ id }) => id === videoId);
            if (video === undefined) return;
            const running = isOther ? null : selected?.stream ?? null;
            const unreadable: Stream[] = [];
            while (unreadable.length < MOST_TRIES && !stop.signal.aborted) {
                const source = chooseForEpisode(without(resources, unreadable), { video, videos: episodes, chosen, running, ranking, isBroken });
                if (source === null) return;
                const segment = await core.transport.encodeStream(source.stream);
                if (segment !== null) {
                    if (!stop.signal.aborted) setFound({ turn, link: getPlayerLink(segment, source.base, { metaTransportUrl, type, id, videoId }), isChecked: source.isChecked });
                    return;
                }
                unreadable.push(source.stream);
            }
        };
        // Its page chooses then.
        choose().catch((error) => console.error('The source of the next episode', error instanceof Error ? error.name : ''));
        return () => stop.abort();
    }, [isAsked, turn, videoId, isOnline, core.transport, live]);

    return isStarted ? null : [found, safe].find((one) => one !== null && one.turn === turn) ?? null;
};

export default useNextSource;
