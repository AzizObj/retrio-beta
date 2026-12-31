// Copyright (C) 2017-2026 Smart code 203358507

import { useCallback, useMemo } from 'react';
import { useCore } from 'stremio/core';
import { useModelState } from 'stremio/common';

type Params = {
    type?: string,
    id?: string,
    videoId?: string,
};

const useDetails = ({ type, id, videoId }: Params): [MetaDetails, () => void, () => void] => {
    const core = useCore();
    const action = useMemo(() => {
        if (typeof type !== 'string' || typeof id !== 'string') {
            return { action: 'Unload' };
        }

        return {
            action: 'Load',
            args: {
                model: 'MetaDetails',
                args: {
                    metaPath: {
                        resource: 'meta',
                        type,
                        id,
                        extra: [],
                    },
                    streamPath: typeof videoId === 'string' && videoId.length > 0 ?
                        {
                            resource: 'stream',
                            type,
                            id: videoId,
                            extra: [],
                        }
                        :
                        null,
                    guessStream: true,
                },
            },
        };
    }, [type, id, videoId]);

    // The core keeps the answer of the same title, a failed one too, until the title is left.
    const reload = useCallback(() => {
        core.transport.dispatch({ action: 'Unload' }, 'meta_details');
        core.transport.dispatch(action, 'meta_details');
    }, [core, action]);

    // The same for the sources. The page of the title stays as it is.
    const reloadStreams = useCallback(() => {
        if (action.args === undefined) return;
        const withoutStreams = { ...action.args, args: { ...action.args.args, streamPath: null, guessStream: false } };
        core.transport.dispatch({ ...action, args: withoutStreams }, 'meta_details');
        core.transport.dispatch(action, 'meta_details');
    }, [core, action]);

    return [useModelState({ model: 'meta_details', action, deps: ['streaming_server'] }) as MetaDetails, reload, reloadStreams];
};

export default useDetails;
