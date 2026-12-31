// Copyright (C) 2026 The Noir Authors

import { useEffect, useState } from 'react';

// As long as the panel takes to slide out, see Drawer.less.
const LEAVES = 200;

/**
 * The panel at the side slides out again, so it stays for a moment after somebody closed it. A menu that opens instead
 * takes its place at once.
 */
const usePanelLeaving = (open: boolean, otherMenu: boolean) => {
    const [wasOpen, setWasOpen] = useState(open);
    const [leaving, setLeaving] = useState(false);
    // Told while the page is made, so the panel is never gone in between.
    if (open !== wasOpen) {
        setWasOpen(open);
        setLeaving(!open);
    } else if (leaving && otherMenu) {
        setLeaving(false);
    }

    useEffect(() => {
        if (!leaving) return;
        const gone = setTimeout(() => setLeaving(false), LEAVES);
        return () => clearTimeout(gone);
    }, [leaving]);

    return leaving;
};

export default usePanelLeaving;
