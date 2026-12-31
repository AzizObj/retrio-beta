// Copyright (C) 2026 The Noir Authors

import { useMemo } from 'react';
import { useSourceChoice } from 'stremio/common/SourceChoice';
import type { Wish } from './pickBest';

const GIGABYTE = 1024 ** 3;

// How the person ranks the sources in the settings. Null leaves them as the add-ons gave them.
const useRanking = (): Wish | null => {
    const { order, quality, size } = useSourceChoice();
    return useMemo(() => order === 'addons' ? null : {
        quality,
        size: size !== null ? size * GIGABYTE : null,
        readyFirst: order === 'ready',
    }, [order, quality, size]);
};

export default useRanking;
