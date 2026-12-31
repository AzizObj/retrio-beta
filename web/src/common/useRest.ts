// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useRef } from 'react';

const REST = 200;

// Tells what the pointer or the focus rests on, so going along a row of titles asks for none of them. The same one
// pointed at again keeps its time.
const useRest = <T>(onRest: (value: T) => void, rest = REST) => {
    const pending = useRef<{ value: T, timer: ReturnType<typeof setTimeout> } | null>(null);
    const latest = useRef(onRest);
    latest.current = onRest;

    const leave = useCallback(() => {
        if (pending.current !== null) clearTimeout(pending.current.timer);
        pending.current = null;
    }, []);

    const point = useCallback((value: T) => {
        if (pending.current?.value === value) return;
        leave();
        pending.current = {
            value,
            timer: setTimeout(() => {
                pending.current = null;
                latest.current(value);
            }, rest),
        };
    }, [leave, rest]);

    useEffect(() => leave, [leave]);

    return { point, leave };
};

export default useRest;
