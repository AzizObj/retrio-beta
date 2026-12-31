// Copyright (C) 2026 The Noir Authors

import { useEffect } from 'react';

// The wheel of a mouse only goes up and down, and over a row it moves the row. At the ends of the row the page goes on.
const useSidewaysWheel = (ref: React.RefObject<HTMLElement>, isThere = true) => {
    useEffect(() => {
        const row = ref.current;
        if (!isThere || row === null) return;

        const onWheel = (event: WheelEvent) => {
            // A touchpad goes to the side by itself, and Ctrl with the wheel changes the size of the interface.
            if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
            const before = row.scrollLeft;
            // Windows can be set to turn whole pages, and then a notch is one of those and not some pixels.
            const distance = event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? event.deltaY * row.clientWidth : event.deltaY;
            row.scrollLeft += distance * (getComputedStyle(row).direction === 'rtl' ? -1 : 1);
            if (row.scrollLeft !== before) event.preventDefault();
        };

        // React listens in a way that cannot stop the page.
        row.addEventListener('wheel', onWheel, { passive: false });
        return () => row.removeEventListener('wheel', onWheel);
    }, [ref, isThere]);
};

export default useSidewaysWheel;
