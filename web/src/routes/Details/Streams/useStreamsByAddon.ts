// Copyright (C) 2017-2026 Smart code 203358507

import { useMemo } from 'react';
import isEmptyAnswer from 'stremio/common/isEmptyAnswer';
import useModelState from 'stremio/common/useModelState';

type StreamGroup = {
    addon: Addon,
    name: string,
    streams: Stream[],
};

type StreamsByAddon = {
    groups: StreamGroup[],
    loadingCount: number,
    total: number,
    // Somebody was asked who can have sources.
    hasAddons: boolean,
    failed: boolean,
};

const mapTitles = (ctx: Ctx) => ({
    titles: ctx.contentSettings
        .filter(({ group, title }) => group === 'Streams' && typeof title === 'string' && title.length > 0)
        .map(({ addon, title }) => ({ transportUrl: addon.transportUrl, title: title as string })),
});

// The files of this device come with every profile, and our engine has them closed. So its silence is no fault, and somebody
// new is told that a service is missing.
const LOCAL_FILES = 'org.stremio.local';
const getAsked = (streams: MetaDetails['streams']) =>
    streams.filter(({ addon, content }) => addon.manifest.id !== LOCAL_FILES || content.type !== 'Err');

// Every add-on was asked, and not one could answer.
const isWithoutAnswer = (streams: MetaDetails['streams']) =>
    getAsked(streams).length > 0 && getAsked(streams).every(({ content }) => content.type === 'Err' && !isEmptyAnswer(content.content));

const useStreamsByAddon = (streams: MetaDetails['streams']): StreamsByAddon => {
    const { titles } = useModelState({ model: 'ctx', action: null, map: mapTitles }) as ReturnType<typeof mapTitles>;
    return useMemo(() => {
        const groups: StreamGroup[] = [];
        let loadingCount = 0;
        let total = 0;
        streams.forEach(({ addon, content }) => {
            if (content.type === 'Loading') {
                loadingCount++;
            } else if (content.type === 'Ready' && content.content.length > 0) {
                const name = titles.find(({ transportUrl }) => transportUrl === addon.transportUrl)?.title ?? addon.manifest.name;
                groups.push({ addon, name, streams: content.content });
                total += content.content.length;
            }
        });

        return {
            groups,
            loadingCount,
            total,
            hasAddons: getAsked(streams).length > 0,
            failed: isWithoutAnswer(streams),
        };
    }, [streams, titles]);
};

export { isWithoutAnswer };
export type { StreamGroup };
export default useStreamsByAddon;
