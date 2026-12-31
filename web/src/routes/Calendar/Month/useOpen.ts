// Copyright (C) 2026 The Noir Authors

import { useCallback } from 'react';
import type { MouseEvent } from 'react';
import { useNavigateWithOrigin } from 'stremio-router';

// A link that comes back to this month.
const useOpen = () => {
    const { navigateWithOrigin } = useNavigateWithOrigin();

    return useCallback((href: string) => ({
        href,
        onClick: (event: MouseEvent) => {
            if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            navigateWithOrigin(href);
        },
    }), [navigateWithOrigin]);
};

export default useOpen;
