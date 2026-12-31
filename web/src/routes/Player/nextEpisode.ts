// Copyright (C) 2026 The Noir Authors

import { serves, type ServingAddon } from 'stremio/common/addonMeta';
import type { SeriesSource } from 'stremio/common/SourceChoice/seriesSource';
import { chooseSource } from '../Details/chooseSource';
import type { Wish } from '../Details/Streams/pickBest';
import { RIGHT, type Episode } from '../Details/Streams/rightEpisode';
import weigh from '../Details/Streams/weigh';
import { ANY, isSlow } from '../Details/Streams/likeness';
import { askForSources } from './newLink';

type Resource = MetaDetails['streams'][number];

// Time enough for the slowest add-ons, and a link works for hours.
const LAST_MINUTES = 5 * 60 * 1000;

const isTimeToChoose = ({ time, duration }: { time: number | null, duration: number | null }) =>
    time !== null && duration !== null && duration > 0 && duration - time <= LAST_MINUTES;

// The core knows only the one name of these words, and an old add-on uses the other.
const withDescription = ({ title, ...stream }: Stream): Stream => ({ ...stream, description: stream.description ?? title }) as Stream;

// What every add-on of the person has for an episode, as the page of the episode would get it.
const askForEpisode = async (addons: ServingAddon[], type: string, videoId: string, signal: AbortSignal): Promise<Resource[]> => {
    const asked = addons.filter((addon) => serves(addon, 'stream', type, videoId));
    return Promise.all(asked.map(async (addon) => {
        const request = { base: addon.transportUrl, path: { resource: 'stream', type, id: videoId, extra: [] } } as unknown as ResourceRequest;
        // The others still have something when one of them does not answer.
        const streams = await askForSources(request, true, signal).catch(() => []);
        return { addon, content: { type: 'Ready', content: streams.map(withDescription) } } as unknown as Resource;
    }));
};

const without = (resources: Resource[], left: Stream[]): Resource[] => left.length === 0 ? resources : resources.map((resource) => {
    const { content } = resource;
    return content.type === 'Ready' ? { ...resource, content: { ...content, content: content.content.filter((stream) => !left.includes(stream)) } } : resource;
});

type Wanted = {
    video: Episode,
    videos: readonly Episode[],
    // What the person took by hand for the series.
    chosen: SeriesSource | null,
    // What plays now, unless the app itself had to take it instead of another one.
    running: Stream | null,
    ranking: Wish | null,
    isBroken: (stream: Stream) => boolean,
};

type Found = {
    stream: Stream,
    base: string,
    // Some file said which episode it is, so this one was held against something.
    isChecked: boolean,
};

// The source that the next episode opens with: chosen as the play button chooses it, so it is the right episode, and the same
// release as this one where there is one. Null when the page of the episode has to say more about it.
const chooseForEpisode = (resources: Resource[], { video, videos, chosen, running, ranking, isBroken }: Wanted): Found | null => {
    const scales = weigh(resources, { video, videos, chosen, running });
    const { stream } = chooseSource(resources, {
        saved: null,
        savedAddon: null,
        hasSavedLink: false,
        isLate: true,
        isRankingLate: true,
        ranking,
        isBroken,
        scales,
    });
    if (stream === null || typeof stream.externalUrl === 'string' || scales.getWorth(stream).grade !== RIGHT) return null;
    const resource = resources.find(({ content }) => content.type === 'Ready' && content.content.includes(stream));
    return resource !== undefined ? { stream, base: resource.addon.transportUrl, isChecked: scales.hasCompared } : null;
};

// Whether the link that the core has for the next episode can be used without asking anybody. It is of the same group, and a
// group can be counted in another way than the series.
const isSafe = (stream: Stream, addon: Resource['addon'], { video, videos, chosen }: Pick<Wanted, 'video' | 'videos' | 'chosen'>): boolean => {
    const resource = { addon, content: { type: 'Ready', content: [stream] } } as unknown as Resource;
    const { grade, sure, unlikeness } = weigh([resource], { video, videos, chosen }).getWorth(stream);
    return grade === RIGHT && sure && !isSlow(stream) && unlikeness === ANY;
};

type Address = { metaTransportUrl: string, type: string, id: string, videoId: string };

const getPlayerLink = (segment: string, base: string, { metaTransportUrl, type, id, videoId }: Address) =>
    `#/player/${[segment, base, metaTransportUrl, type, id, videoId].map(encodeURIComponent).join('/')}`;

export { askForEpisode, chooseForEpisode, getPlayerLink, isSafe, isTimeToChoose, without };
