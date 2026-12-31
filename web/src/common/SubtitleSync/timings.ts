// Copyright (C) 2026 The Noir Authors

import createList from './createList';

// From this time of the video on: time in the video = time in the subtitle * rate + offset. In seconds.
export type TimingSegment = {
    from: number,
    rate: number,
    offset: number,
};

// Nothing to change is an empty list. A result that the user took back is null.
type Timing = {
    segments: TimingSegment[] | null,
};

// How much later than in the subtitle its lines are shown at a time of the video, in seconds.
export const getOffsetAt = (segments: TimingSegment[], time: number): number => {
    const segment = segments.filter(({ from }) => from <= time).pop() ?? segments[0];
    return segment === undefined ? 0 : time - (time - segment.offset) / segment.rate;
};

const isSegment = (segment: TimingSegment | null) => [segment?.from, segment?.rate, segment?.offset].every(Number.isFinite);

const timings = createList<Timing>('subtitleSegments', ({ segments }) => segments === null || (Array.isArray(segments) && segments.every(isSegment)));

export const readTiming = (file: string, track: string): TimingSegment[] | null | undefined => timings.find(file, track)?.segments;

// Without any it is as if nobody had looked for it.
export const saveTiming = (file: string, track: string, segments?: TimingSegment[] | null) => timings.put(file, track, segments === undefined ? null : { segments });
