// Copyright (C) 2026 The Noir Authors

import createList from './createList';

// The delay the viewer set by hand belongs to one file and the subtitle it was set for.
const delays = createList<{ delay: number }>('subtitleDelays', ({ delay }) => Number.isFinite(delay));

export const readDelay = (file: string, track: string): number => delays.find(file, track)?.delay ?? 0;

export const saveDelay = (file: string, track: string, delay: number) => delays.put(file, track, delay === 0 ? null : { delay });
