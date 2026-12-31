// Copyright (C) 2026 The Noir Authors

import { useEffect } from 'react';
import useProfile from 'stremio/common/useProfile';
import { decodePicture, prepareDetails } from 'stremio/components/PeekCard/preparePeek';
import { lacksWords } from './useTitle';

// After the person rests on a title: the next two and the one before it.
const REST = 250;
const NEIGHBOURS = [1, 2, -1];

// What the window shows of the titles beside the chosen one, with their pictures decoded, so going to one of them shows it at once.
const usePreparedNeighbours = (items: MetaItemPreviewCatalogsWithExtra[] | null, chosen: number) => {
    const { addons } = useProfile();

    useEffect(() => {
        if (items === null) return;
        const timer = setTimeout(() => {
            NEIGHBOURS.forEach((step) => {
                const item = items[chosen + step];
                if (item === undefined) return;
                prepareDetails(item, async () => addons ?? [], lacksWords)
                    .then((url) => url !== null ? decodePicture(url) : undefined)
                    .catch((error) => console.error('TitleWindow', error));
            });
        }, REST);
        return () => clearTimeout(timer);
    }, [items, chosen, addons]);
};

export default usePreparedNeighbours;
