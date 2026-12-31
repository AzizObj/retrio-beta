// Copyright (C) 2026 The Noir Authors

import { useEffect, useSyncExternalStore } from 'react';
import { useOffersNames } from './useName';
import { getOwnText, isAwaited, subscribeToNames, wantWords } from './words';

type Item = { id?: string | null, type?: string | null, description?: string | null };

const ARABIC = /[\u0621-\u064a]/;

// What a title is about, in the language of the person. Our own films have it already in the words of TMDB, and every other
// add-on writes in its own language. Empty for a moment, while the Arabic words are on their way.
const useText = (item: Item | null | undefined): string => {
    const id = item?.id ?? '';
    const type = item?.type ?? '';
    const text = item?.description ?? '';
    const isForeign = useOffersNames() && !ARABIC.test(text);

    const own = useSyncExternalStore(subscribeToNames, () => isForeign ? getOwnText(id) : null);
    const isComing = useSyncExternalStore(subscribeToNames, () => isForeign && isAwaited({ id, type }));

    useEffect(() => {
        if (isForeign) wantWords({ id, type });
    }, [isForeign, id, type]);

    return own ?? (isComing ? '' : text);
};

export default useText;
