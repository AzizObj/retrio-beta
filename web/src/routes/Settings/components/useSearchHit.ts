// Copyright (C) 2026 The Noir Authors

import { useCallback, useContext, useState } from 'react';
import SearchHitContext from '../SearchHitContext';

// What a search led to lights up and takes the focus, and it can hold it until the focus moves on.
const useSearchHit = (rowId?: string) => {
    const hit = useContext(SearchHitContext) === rowId && rowId !== undefined;
    const [focused, setFocused] = useState(false);

    const onFocus = useCallback((event: React.FocusEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget) setFocused(true);
    }, []);

    const onBlur = useCallback((event: React.FocusEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget) setFocused(false);
    }, []);

    return { hit, place: { 'data-row': rowId, tabIndex: hit || focused ? -1 : undefined, onFocus, onBlur } };
};

export default useSearchHit;
