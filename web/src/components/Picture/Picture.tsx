// Copyright (C) 2026 The Noir Authors

import React, { useState } from 'react';
import classNames from 'classnames';
import useSecondChance from 'stremio/common/useSecondChance';
import styles from './Picture.less';

type Props = {
    className?: string,
    // The best one first. The next one takes the place of one that cannot be had.
    sources: (string | null | undefined)[],
};

const Picture = ({ className, sources }: Props) => {
    const [failed, setFailed] = useState<string[]>([]);
    const [ready, setReady] = useState<string | null>(null);
    const source = sources.find((url): url is string => typeof url === 'string' && url.length > 0 && !failed.includes(url));
    useSecondChance(failed.length > 0, () => setFailed([]));
    if (source === undefined) return null;

    return (
        <img
            key={source}
            className={classNames(className, styles['picture'], { [styles['ready']]: ready === source })}
            src={source}
            alt={''}
            loading={'lazy'}
            decoding={'async'}
            draggable={false}
            onLoad={() => setReady(source)}
            onError={() => setFailed((failed) => [...failed, source])}
        />
    );
};

export default Picture;
