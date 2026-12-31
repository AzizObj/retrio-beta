// Copyright (C) 2026 The Noir Authors

import { DOUBTFUL, RIGHT, type Verdict } from '../Streams/rightEpisode';
import type { StreamGroup } from '../Streams/useStreamsByAddon';

export type Source = {
    id: string,
    stream: Stream,
    addonUrl: string,
    addonName: string,
};

// The one behind the main button, then everything that plays here, then what is another episode or only a part of it, then the
// links to other apps and websites.
const getPlace = (stream: Stream, playing: Stream | null, grade: Verdict['grade']) => {
    if (stream === playing) return 0;
    return typeof stream.externalUrl === 'string' ? 4 : grade >= DOUBTFUL ? grade : 1;
};

// The list, and what stands behind a line at its end because it can be another episode. When there is nothing else, nothing is
// put away.
export const splitSources = (sources: Source[], playing: Stream | null, getGrade: (stream: Stream) => Verdict['grade']): { main: Source[], doubtful: Source[] } => {
    const isPlayable = ({ stream }: Source) => typeof stream.externalUrl !== 'string';
    const isDoubtful = (source: Source) => isPlayable(source) && getGrade(source.stream) >= DOUBTFUL;
    if (!sources.some((source) => isPlayable(source) && !isDoubtful(source))) return { main: sources, doubtful: [] };
    const isAway = (source: Source) => source.stream !== playing && isDoubtful(source);
    return { main: sources.filter((source) => !isAway(source)), doubtful: sources.filter(isAway) };
};

// In each place they keep the order of the addons, because the person chose it there.
export const getSources = (groups: StreamGroup[], playing: Stream | null, getGrade: (stream: Stream) => Verdict['grade'] = () => RIGHT): Source[] => {
    const sources = groups.flatMap(({ addon, name, streams }) => streams.map((stream, index) => ({
        id: `${addon.transportUrl} ${index}`,
        stream,
        addonUrl: addon.transportUrl,
        addonName: name,
    })));
    const places = new Map(sources.map(({ stream }) => [stream, getPlace(stream, playing, getGrade(stream))]));
    return sources.sort((a, b) => (places.get(a.stream) ?? 0) - (places.get(b.stream) ?? 0));
};
