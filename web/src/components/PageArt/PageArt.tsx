// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { createPortal } from 'react-dom';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import { useHost } from './host';

type Props = {
    children: React.ReactNode,
};

// The big picture of a page. It belongs to the whole window and not to the page, so it goes on under the navigation
// and never ends at an edge of the page.
const PageArt = ({ children }: Props) => {
    const host = useHost();
    const isActive = useRouteActive();
    return host !== null && isActive ? createPortal(children, host) : null;
};

export default PageArt;
