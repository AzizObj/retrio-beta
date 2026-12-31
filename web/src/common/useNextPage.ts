// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useRef, type RefObject } from 'react';

type Options = {
    // What the page is about. Another one starts from its beginning.
    list: unknown,
    count: number,
    hasNextPage: boolean,
    loadNextPage: () => void,
    // How far from the end of the page the next part is asked for, in pixels.
    before: number,
    // What changes how high the page is, besides the number of its items.
    layout?: unknown,
};

// Asks for the next part of a list when its end is near: while the person scrolls, and also when a part arrived that
// did not fill the page. The same end is asked about once, until the person goes away from it and comes back.
const useNextPage = (ref: RefObject<HTMLElement>, { list, count, hasNextPage, loadNextPage, before, layout }: Options) => {
    const askedAt = useRef<number | null>(null);

    useEffect(() => {
        askedAt.current = null;
    }, [list]);

    const ask = useCallback(() => {
        const page = ref.current;
        if (page === null || !hasNextPage || count === 0) return;
        if (page.scrollTop + page.clientHeight < page.scrollHeight - before) {
            askedAt.current = null;
        } else if (askedAt.current !== count) {
            askedAt.current = count;
            loadNextPage();
        }
    }, [ref, list, count, hasNextPage, loadNextPage, before]);

    useEffect(ask, [ask, layout]);

    return ask;
};

export default useNextPage;
