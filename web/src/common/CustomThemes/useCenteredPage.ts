// Copyright (C) 2026 The Noir Authors

import { useLayoutEffect } from 'react';
import { useRouteActive } from 'stremio/common/useRouteFocused';

// A page with its content in the middle. The scene leaves that part dark, so nothing crosses the text.
const useCenteredPage = () => {
    // The router keeps the page under the one on screen, so leaving it does not remove it.
    const active = useRouteActive();

    useLayoutEffect(() => {
        if (!active) return;

        document.documentElement.toggleAttribute('data-centered-page', true);
        return () => document.documentElement.removeAttribute('data-centered-page');
    }, [active]);
};

export default useCenteredPage;
