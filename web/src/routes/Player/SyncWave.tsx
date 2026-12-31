// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import styles from './SyncWave.less';

type Props = {
    className?: string,
    // From 0 to 100.
    progress: number,
};

const SyncWave = ({ className, progress }: Props) => (
    <div className={classNames(className, styles['wave'])} aria-hidden={true}>
        <div style={{ transform: `scaleX(${progress / 100})` }} />
    </div>
);

export default SyncWave;
