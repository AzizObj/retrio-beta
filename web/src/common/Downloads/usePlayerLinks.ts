// Copyright (C) 2026 The Noir Authors

import { useEffect, useState } from 'react';
import { useCore } from 'stremio/core';
import type { Download } from './engine';
import { toPlayerLink } from './links';
import useDownloads from './useDownloads';

// The address of the player for every film that is here, by its id.
const usePlayerLinks = (downloads: Download[]): Record<string, string> => {
    const { transport } = useCore();
    const base = useDownloads()?.base ?? null;
    const [links, setLinks] = useState<Record<string, string>>({});
    const ready = downloads.filter(({ state }) => state === 'ready');
    // The list comes again every second, and mostly nothing in it is new.
    const key = [base, ...ready.map(({ id }) => id)].join(' ');

    useEffect(() => {
        if (base === null) return;
        let isOver = false;
        ready.forEach((download) => {
            toPlayerLink(transport.encodeStream, download, base)
                .then((link) => {
                    if (!isOver) setLinks((links) => ({ ...links, [download.id]: link }));
                })
                .catch((error) => console.error('Downloads', error));
        });
        return () => {
            isOver = true;
        };
    }, [key, transport]);

    return links;
};

export default usePlayerLinks;
