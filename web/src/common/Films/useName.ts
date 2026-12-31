// Copyright (C) 2026 The Noir Authors

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { areNamesOwn, getOwnName, getVersion, subscribeToNames, wantWords } from './words';
import useEngine from './useEngine';

type Item = { id?: string | null, type?: string | null, name?: string | null };

// Only the Arabic interface offers other names, and they come from TMDB.
export const useOffersNames = () => {
    const { i18n } = useTranslation();
    const engine = useEngine();
    return i18n.language.startsWith('ar') && engine !== null && engine.ready && !engine.refused;
};

export const useOwnNames = () => {
    const isOwn = useSyncExternalStore(subscribeToNames, areNamesOwn);
    return useOffersNames() && isOwn;
};

// The name of a title in the language of the person, or null when they read the one it has.
const useOwnName = (item: Item | null | undefined): string | null => {
    const isOwn = useOwnNames();
    const id = item?.id ?? '';
    const type = item?.type ?? '';
    const own = useSyncExternalStore(subscribeToNames, () => isOwn ? getOwnName(id) : null);

    useEffect(() => {
        if (isOwn) wantWords({ id, type });
    }, [isOwn, id, type]);

    return own;
};

// The name of a title as the person reads it. Only for the screen: whatever is saved or sent takes the name of the item.
export const useName = (item: Item | null | undefined): string => useOwnName(item) ?? item?.name ?? '';

// The name that stands large on a page. A logo is a picture of the English one, so it goes when the person reads another.
export const useNameplate = (item: (Item & { logo?: string | null }) | null | undefined): { name: string, logo: string | null } => {
    const own = useOwnName(item);
    return { name: own ?? item?.name ?? '', logo: own === null ? item?.logo ?? null : null };
};

// Another number whenever a name has come, for a list that is made with the names.
export const useNamesVersion = () => useSyncExternalStore(subscribeToNames, getVersion);

// The names of the shows of the calendar, which knows only the shows.
export const useShowNames = (shows: Item[]): string[] => {
    const isOwn = useOwnNames();
    const version = useNamesVersion();

    useEffect(() => {
        if (isOwn) shows.forEach(({ id }) => wantWords({ id: id ?? '', type: 'series' }));
    }, [isOwn, shows]);

    return useMemo(() => shows.map(({ id, name }) => (isOwn ? getOwnName(id ?? '') : null) ?? name ?? ''), [isOwn, shows, version]);
};
