// Copyright (C) 2026 The Noir Authors

import { useEffect, useState } from 'react';
import { useLiveRef } from 'stremio/common';
import { useCore } from 'stremio/core';
import { getStreamSegment } from 'stremio/common/savedStreamLink';
import { getAddress, type Episode } from './nextFilm';

type Props = {
    // The episode that opens after this one, or null when none does.
    nextVideo: Episode | null,
    // What it opens with. Null as long as nobody knows.
    link: string | null,
    isTime: boolean,
    serverUrl: string | null,
    // Has the film at this address ready until the function that it returns is called.
    prepare: (address: string) => () => void,
};

// Has the beginning of the next episode ready, so that it opens at once.
const useNextFilm = ({ nextVideo, link: nextLink, isTime, serverUrl, prepare }: Props) => {
    const core = useCore();
    const link = nextVideo !== null ? nextLink : null;
    const [readyLink, setReadyLink] = useState<string | null>(null);
    const live = useLiveRef({ nextVideo, serverUrl, prepare });

    // It stays ready when the viewer goes back a little.
    useEffect(() => {
        if (isTime || link !== readyLink) setReadyLink(isTime ? link : null);
    }, [isTime, link, readyLink]);

    useEffect(() => {
        const segment = getStreamSegment(readyLink);
        const { nextVideo, serverUrl, prepare } = live.current;
        if (segment === null || nextVideo === null) return;
        let active = true;
        let stop: (() => void) | null = null;
        core.transport.decodeStream(segment)
            .then((stream) => active ? getAddress(stream, nextVideo, serverUrl) : null)
            .then((address) => {
                if (active && address !== null) stop = prepare(address);
            })
            // It opens like any other episode then.
            .catch((error) => console.error('The next episode is not ready', error));
        return () => {
            active = false;
            stop?.();
        };
    }, [core.transport, live, readyLink]);
};

export default useNextFilm;
