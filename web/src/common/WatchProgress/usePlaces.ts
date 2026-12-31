// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';
import { NO_PLACES, getPlaces, subscribe } from './places';

// The places of one title, by the id of the episode.
const usePlaces = (titleId: string | null | undefined) => {
    return useSyncExternalStore(subscribe, () => titleId ? getPlaces(titleId) : NO_PLACES);
};

export default usePlaces;
