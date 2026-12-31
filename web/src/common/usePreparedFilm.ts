// Copyright (C) 2026 The Noir Authors

import { useEffect, useState } from 'react';
import { useCore } from 'stremio/core';
import { usePlatform } from 'stremio/common/Platform';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import { NO_PLACE, type Place } from 'stremio/common/WatchProgress';
import prepareFilm, { getFilmAddress } from './prepareFilm';
import { getStreamSegment } from './savedStreamLink';

// Has the film of a saved place ready before somebody presses play. True as soon as its link opens and still leads to
// the same file, so that nobody has to ask the add-ons for a new one.
const usePreparedFilm = (place: Place | null): boolean => {
    const core = useCore();
    const { shell } = usePlatform();
    // A page stays there under the player, and its place moves on while the film plays.
    const isActive = useRouteActive();
    const [readyLink, setReadyLink] = useState<string | null>(null);
    const { link, time, size } = isActive && place !== null ? place : NO_PLACE;

    useEffect(() => {
        const segment = getStreamSegment(link);
        if (!shell.active || segment === null) return;
        let active = true;
        let stop: (() => void) | null = null;
        core.transport.decodeStream(segment).then((stream) => {
            const address = getFilmAddress(stream);
            if (!active || address === null) return;
            const knownSize = size ?? stream.behaviorHints?.videoSize;
            stop = prepareFilm(shell, address, time, (opened) => {
                setReadyLink(opened !== null && opened === knownSize ? link : null);
            });
        }).catch((error) => console.error('The film is not ready', error));
        return () => {
            active = false;
            stop?.();
        };
    }, [core.transport, shell.active, link, time, size]);

    return link !== null && readyLink === link;
};

export default usePreparedFilm;
