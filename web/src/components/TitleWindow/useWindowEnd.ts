// Copyright (C) 2026 The Noir Authors

import { useLayoutEffect, useRef, useState } from 'react';
import { getInterfaceRect } from 'stremio/common/interfaceScale';

// How far a part of the page reaches from the start side of the app, with everything that stands before it.
const useWindowEnd = <T extends HTMLElement>() => {
    const ref = useRef<T>(null);
    const [end, setEnd] = useState(0);

    useLayoutEffect(() => {
        const element = ref.current;
        if (element === null) return;
        const measure = () => {
            const { left, right } = getInterfaceRect(element);
            const isRtl = getComputedStyle(element).direction === 'rtl';
            setEnd(Math.round(isRtl ? getInterfaceRect(document.body).right - left : right));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        observer.observe(document.body);
        return () => observer.disconnect();
    }, []);

    return { ref, end };
};

export default useWindowEnd;
