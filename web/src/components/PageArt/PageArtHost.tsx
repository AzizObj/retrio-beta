// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useRef } from 'react';
import { setHost } from './host';
import styles from './PageArt.less';

// Where the pages draw their big picture: behind the whole app, over the scene of the theme.
const PageArtHost = () => {
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setHost(ref.current);
        return () => setHost(null);
    }, []);

    return <div ref={ref} className={styles['host']} aria-hidden={true} />;
};

export default PageArtHost;
