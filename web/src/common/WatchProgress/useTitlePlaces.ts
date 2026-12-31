// Copyright (C) 2026 The Noir Authors

import { useEffect, useMemo } from 'react';
import { setPlaces, type Places } from './places';
import { followLibrary } from './library';
import usePlaces from './usePlaces';

type MetaItemOfTitle = Pick<MetaItemMetaDetails, 'id' | 'type'> & { videos: Video[] };

// The places of the title on its page. The page knows more than the player, so it also brings them up to date.
// They are there before the title is, so what goes on does not have to wait for it.
const useTitlePlaces = (titleId: string | undefined, metaItem: MetaItemOfTitle | null, libraryItem: LibraryItem | null): Places => {
    const places = usePlaces(metaItem?.id ?? titleId);
    const followed = useMemo(() => {
        return metaItem !== null && libraryItem !== null ?
            followLibrary(places, { isFilm: metaItem.type === 'movie', videos: metaItem.videos, state: libraryItem.state })
            :
            places;
    }, [places, metaItem, libraryItem]);

    useEffect(() => {
        if (metaItem !== null && followed !== places) setPlaces(metaItem.id, followed);
    }, [metaItem, followed, places]);

    return followed;
};

export default useTitlePlaces;
