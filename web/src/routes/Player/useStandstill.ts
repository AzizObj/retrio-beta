// Copyright (C) 2026 The Noir Authors

import { useEffect, useState } from 'react';

// Nothing new was heard for so long, in milliseconds.
export const NOTHING_NEW = 20000;

// Whether something that runs got nothing new for a while. Nothing is said about one that does not run, and another
// `turn` is a new one.
const useStandstill = (got: number | null, turn: number) => {
    const [stood, setStood] = useState<number | null>(null);

    useEffect(() => {
        if (got === null) return;
        const timeout = setTimeout(() => setStood(got), NOTHING_NEW);
        return () => {
            clearTimeout(timeout);
            setStood(null);
        };
    }, [got, turn]);

    return got !== null && stood === got;
};

export default useStandstill;
