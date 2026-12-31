// Copyright (C) 2026 The Noir Authors

import { useCallback, useSyncExternalStore } from 'react';
import { getSeriesSource, subscribeToSeriesSources, type SeriesSource } from './seriesSource';

// The source that the person took by hand for a series. Null when they never did.
const useSeriesSource = (titleId: string | null | undefined): SeriesSource | null => {
    return useSyncExternalStore(subscribeToSeriesSources, useCallback(() => getSeriesSource(titleId), [titleId]));
};

export default useSeriesSource;
