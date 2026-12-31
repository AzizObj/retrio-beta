// Copyright (C) 2026 The Noir Authors

import { useMemo } from 'react';
import { useShowNames } from 'stremio/common/Films';

// The calendar has the id of the episode. The one of its show is in the link of its page, before the last part.
export const getShowId = ({ deepLinks }: Pick<CalendarContentItem, 'deepLinks'>) => decodeURIComponent(deepLinks.metaDetailsStreams.split('/').slice(-2)[0]);

// The names of the shows of these episodes, as the person reads them.
export const useNamesOf = (items: Pick<CalendarContentItem, 'deepLinks' | 'name'>[]): string[] => {
    return useShowNames(useMemo(() => items.map((item) => ({ id: getShowId(item), name: item.name })), [items]));
};
