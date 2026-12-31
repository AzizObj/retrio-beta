// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import type { Shown } from '../describe';
import Percent from '../Percent';
import useWords from '../useWords';
import Cover from './Cover';
import styles from './Cover.less';

type Props = {
    download: Shown,
    onChoose: (id: string) => void,
};

// A cover that gets its colors from its foot up, as far as the film is here.
const Coming = ({ download, onChoose }: Props) => {
    const { name, episode, progress } = useWords(download);
    const { id, percent, state } = download;

    return (
        <Button
            className={classNames(styles['coming'], { [styles['still']]: state !== 'running' })}
            style={{ '--done': `${percent}%` } as React.CSSProperties}
            aria-label={[name, episode, `${percent}%`, progress].filter(Boolean).join(', ')}
            activateOnSpace={true}
            onClick={() => onChoose(id)}
        >
            <Cover className={styles['colorless']} download={download} name={name}>
                <div className={styles['colors']}><Cover download={download} name={name} /></div>
                <div className={styles['level-place']}><div className={styles['level']} /></div>
                <Percent className={styles['percent']} value={percent} />
            </Cover>
            <span className={styles['name']} dir={'auto'} title={name}>{name}</span>
            <span className={styles['facts']}>{[episode, progress].filter(Boolean).join(' · ') || '\u00a0'}</span>
        </Button>
    );
};

export default Coming;
