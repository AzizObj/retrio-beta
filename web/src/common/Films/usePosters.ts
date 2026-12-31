// Copyright (C) 2026 The Noir Authors

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { getLastAddress } from './engine';
import { withoutOldPicture } from './oldPictures';
import useEngine from './useEngine';
import { areNamesOwn, getEnglishPoster, getOwnPoster, isAwaited, isEngineAwaited, subscribeToNames, wantWords } from './words';

type Item = { id?: string | null, type?: string | null };

// The posters of a title as the person sees them, the best one first: who reads its Arabic name sees that name on the poster
// too, where TMDB has such a one. A title that was saved without a poster, or with an old address, gets one from TMDB as well.
// Null for a moment, while it is not known which one that is.
// Only for the screen: whatever is saved or sent takes the poster of the item.
const usePosters = (item: Item, poster: string | null | undefined): (string | null | undefined)[] | null => {
    const { i18n } = useTranslation();
    const engine = useEngine();
    const saved = withoutOldPicture(poster);
    const isMissing = !saved;
    const wantsOwn = useSyncExternalStore(subscribeToNames, areNamesOwn) && i18n.language.startsWith('ar');
    const isReady = engine !== null && engine.ready && !engine.refused;
    const id = item.id ?? '';
    const type = item.type ?? '';

    const better = useSyncExternalStore(subscribeToNames, () =>
        (isReady && wantsOwn ? getOwnPoster(id) : null) ?? (isReady && isMissing ? getEnglishPoster(id) : null));
    const isComing = useSyncExternalStore(subscribeToNames, () => {
        const isAsked = wantsOwn && isAwaited({ id, type }) || isMissing && isAwaited({ id, type, language: 'en' });
        return isAsked && (isReady || engine === null && isEngineAwaited() && getLastAddress() !== null);
    });

    useEffect(() => {
        if (isReady && wantsOwn) wantWords({ id, type });
        if (isReady && isMissing) wantWords({ id, type, language: 'en' });
    }, [isReady, wantsOwn, isMissing, id, type]);

    return useMemo(() => better === null && isComing ? null : [better, saved], [better, isComing, saved]);
};

export default usePosters;
