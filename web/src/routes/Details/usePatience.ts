// Copyright (C) 2026 The Noir Authors

import { useEffect, useState } from 'react';

// Whether something was waited for longer than `limit`, in milliseconds. Another key is something else to wait for.
const usePatience = (isWaiting: boolean, key: string | null, limit: number): boolean => {
    const [late, setLate] = useState<{ key: string | null } | null>(null);

    useEffect(() => {
        if (!isWaiting) return;
        const timeout = setTimeout(() => setLate({ key }), limit);
        return () => {
            clearTimeout(timeout);
            setLate(null);
        };
    }, [isWaiting, key, limit]);

    return isWaiting && late !== null && late.key === key;
};

export default usePatience;
