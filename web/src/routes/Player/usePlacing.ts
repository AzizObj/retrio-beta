// Copyright (C) 2026 The Noir Authors

import { useEffect, useRef, useState } from 'react';

const DURATION = 2500;

// True while the person moves the subtitles up or down, so the bar steps aside and every step is seen where it is.
const usePlacing = (place: number | null, menuOpen: boolean) => {
    const last = useRef(place);
    const [placing, setPlacing] = useState(false);

    useEffect(() => {
        const moved = last.current !== null && place !== null && last.current !== place;
        last.current = place;
        if (!menuOpen || !moved) {
            setPlacing(false);
            return;
        }
        setPlacing(true);
        const timeout = setTimeout(() => setPlacing(false), DURATION);
        return () => clearTimeout(timeout);
    }, [place, menuOpen]);

    return placing;
};

export default usePlacing;
