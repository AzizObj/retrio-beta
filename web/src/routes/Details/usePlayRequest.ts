// Copyright (C) 2026 The Noir Authors

import { useEffect, useRef } from 'react';
import type { NavigateFunction } from 'react-router';
import { toPath } from 'stremio-router';
import type { PrimaryAction } from './Actions';
import { getPlayRequestDecision } from './playRequest';

type Options = {
    requested: boolean,
    // The video of the address, and the one that the page has by now.
    routeVideoId: string | undefined,
    streamId: string | null,
    action: PrimaryAction | null,
    // The add-ons gave the link of the action just now.
    isNewLink: boolean,
    loading: boolean,
    location: { key: string, pathname: string, search: string, state: unknown },
    navigate: NavigateFunction,
};

const usePlayRequest = ({ requested, routeVideoId, streamId, action, isNewLink, loading, location, navigate }: Options) => {
    const handled = useRef(false);
    const handledKey = useRef(location.key);
    useEffect(() => {
        if (handledKey.current !== location.key) {
            handledKey.current = location.key;
            handled.current = false;
        }
        if (!requested || handled.current) return;
        const decision = getPlayRequestDecision(requested, routeVideoId, action, loading, streamId);
        if (decision === 'ignore' || decision === 'waiting') return;
        handled.current = true;
        if (decision === 'ready' && action?.href) {
            action.onClick?.();
            navigate(toPath(action.href), { replace: true, state: { isNewLink } });
        } else {
            const search = new URLSearchParams(location.search);
            search.delete('play');
            navigate({ pathname: location.pathname, search: search.toString() ? `?${search.toString()}` : '' }, { replace: true, state: location.state });
        }
    }, [requested, routeVideoId, streamId, action, isNewLink, loading, location, navigate]);
};

export default usePlayRequest;
