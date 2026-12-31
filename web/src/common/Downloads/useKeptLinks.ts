// Copyright (C) 2026 The Noir Authors

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useCore } from 'stremio/core';
import { getDownloads, subscribeToDownloads } from './engine';
import { findKept, toPlayerLink } from './links';

const NOTHING: Record<string, string> = {};

// The addresses that play a title from this computer, by the film or the episode. The player asks for them too, so
// nothing is drawn again while other films come down.
const useKeptLinks = (titleId: string | undefined): Record<string, string> => {
    const { transport } = useCore();
    const [links, setLinks] = useState(NOTHING);
    const kept = useSyncExternalStore(subscribeToDownloads, () => {
        const { base, films } = getDownloads() ?? { base: '', films: [] };
        return [base, ...findKept(films, titleId).map(({ id }) => id)].join(' ');
    });

    useEffect(() => {
        const downloads = getDownloads();
        const films = findKept(downloads?.films ?? [], titleId);
        if (downloads === null || films.length === 0) {
            setLinks(NOTHING);
            return;
        }
        let isOver = false;
        Promise.all(films.map(async (download) => {
            const { film } = download.about;
            return [film.videoId ?? film.id, await toPlayerLink(transport.encodeStream, download, downloads.base)] as const;
        }))
            .then((entries) => {
                if (!isOver) setLinks(Object.fromEntries(entries));
            })
            .catch((error) => console.error('Downloads', error));
        return () => {
            isOver = true;
        };
    }, [kept, titleId, transport]);

    return links;
};

export default useKeptLinks;
