// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useState } from 'react';
import type { Kind } from './parts';

// The button stands alone for so long. After that it comes and goes with the controls.
const OFFER_TIME = 10 * 1000;

// Whether the button over `kind` is there now. It is offered when the video comes to such a part, wherever in the part
// that is, and somebody who closed it gets it again only at the next part. While something else covers it, it waits.
const useSkipPart = (kind: Kind | null, controlsShown: boolean, covered: boolean) => {
    const [closed, setClosed] = useState<Kind | null>(null);
    const [rested, setRested] = useState<Kind | null>(null);

    useEffect(() => {
        setClosed(null);
        setRested(null);
    }, [kind]);

    useEffect(() => {
        if (kind === null || covered) return;

        const timeout = setTimeout(() => setRested(kind), OFFER_TIME);
        return () => clearTimeout(timeout);
    }, [kind, covered]);

    const open = kind !== null && closed !== kind && !covered;
    return {
        shown: open && (rested !== kind || controlsShown),
        // It stands over the video by itself, so the key that goes back closes it first.
        offered: open && rested !== kind,
        close: useCallback(() => setClosed(kind), [kind]),
    };
};

export default useSkipPart;
