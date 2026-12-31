// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useRef, useState } from 'react';
import isPageCovered from 'stremio/common/closesFirst';
import { readCopiedLink } from 'stremio/common/FirstStart';
import { useRouteActive } from 'stremio/common/useRouteFocused';

// The link of an add-on that the person copied somewhere else. It is looked for when the window comes back to the front,
// and only while this page waits for one.
const useCopiedLink = () => {
    const [link, setLink] = useState<string | null>(null);
    // Nothing came of this one. It stays on the page, and the next one that is copied takes its place.
    const [failed, setFailed] = useState<string | null>(null);
    const refused = useRef<string | null>(null);
    // The router keeps this page under the next one, and there it must not read anything.
    const isWaiting = useRouteActive() && link === failed;
    const isWaitingRef = useRef(isWaiting);
    isWaitingRef.current = isWaiting;

    const take = useCallback((text: string) => {
        const found = readCopiedLink(text);
        if (found !== null) setLink(found);
        return found !== null;
    }, []);

    const look = useCallback(async (isAsked: boolean) => {
        if (!isAsked && isPageCovered()) return false;
        try {
            const text = await navigator.clipboard.readText();
            const found = readCopiedLink(text);
            // Nobody asked for this one, and without the lock everybody on the way could read the key in it.
            if (!isAsked && !found?.startsWith('https:')) return false;
            // Another link can have come in the meantime.
            return isWaitingRef.current && found !== refused.current && take(text);
        } catch {
            // The window is not in front any more, or there are no words on the clipboard.
            return false;
        }
    }, [take]);

    useEffect(() => {
        if (!isWaiting) return;
        const onFocus = () => { look(false); };
        onFocus();
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
    }, [isWaiting, look]);

    return {
        link,
        take,
        // A press asks for it, so the one that was refused counts again.
        paste: useCallback(() => {
            refused.current = null;
            return look(true);
        }, [look]),
        fail: useCallback(() => setFailed(link), [link]),
        // The one that failed may be copied once more: its page can be back by then.
        refuse: useCallback(() => {
            refused.current = link === failed ? null : link;
            setFailed(null);
            setLink(null);
        }, [link, failed]),
    };
};

export default useCopiedLink;
