// Copyright (C) 2026 The Noir Authors

import { useEffect, useState } from 'react';
import { useCore } from 'stremio/core';
import { getStreamSegment } from 'stremio/common/savedStreamLink';

const useSavedStream = (link: string | null): { stream: Stream | null, pending: boolean } => {
    const core = useCore();
    const [saved, setSaved] = useState<{ link: string | null, stream: Stream | null }>({ link: null, stream: null });
    useEffect(() => {
        const segment = getStreamSegment(link);
        if (segment === null) {
            setSaved({ link, stream: null });
            return;
        }
        let active = true;
        core.transport.decodeStream(segment).then((stream) => {
            if (active) setSaved({ link, stream });
        }, () => {
            if (active) setSaved({ link, stream: null });
        });
        return () => { active = false; };
    }, [core.transport, link]);
    return { stream: saved.link === link ? saved.stream : null, pending: saved.link !== link && getStreamSegment(link) !== null };
};

export default useSavedStream;
