// Copyright (C) 2026 The Noir Authors

import { useEffect } from 'react';
import { usePlatform } from 'stremio/common';
import { useCore } from 'stremio/core';

// The desktop app starts the streaming server again when it stops. What the core knows about the server is old then.
const useServerRestart = () => {
    const core = useCore();
    const { shell: { on, off } } = usePlatform();

    useEffect(() => {
        const onRestarted = () => {
            core.transport.dispatch({
                action: 'StreamingServer',
                args: {
                    action: 'Reload',
                },
            });
        };
        on('server-restarted', onRestarted);
        return () => off('server-restarted', onRestarted);
    }, [core.transport, on, off]);
};

export default useServerRestart;
