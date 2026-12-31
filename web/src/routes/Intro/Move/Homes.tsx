// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import { FROM, type From } from 'stremio/common/Moving';
import { Button } from 'stremio/components';
import ProfilePicture from 'stremio/components/ProfilePicture';
import styles from './Who.less';

// Each has a color of its own, and none of them is the one of this app.
const HOMES: { from: From, cassette: number }[] = [
    { from: 'stremio', cassette: 2 },
    { from: 'nuvio', cassette: 5 },
];

type Props = {
    onChoose: (from: From) => void,
};

// Where a library can come from, as two cassettes with the name of the app on their tape.
const Homes = ({ onChoose }: Props) => (
    <div className={styles['who']} style={{ '--count': HOMES.length } as React.CSSProperties}>
        {HOMES.map(({ from, cassette }, index) => (
            <Button key={from} className={classNames(styles['person'], styles['coming'])} activateOnSpace={true} onClick={() => onChoose(from)} {...(index === 0 ? { 'data-first': '' } : {})}>
                <span className={styles['cover']}>
                    <ProfilePicture className={styles['picture']} cassette={cassette} picture={null} />
                </span>
                <span className={styles['name']}>{FROM[from]}</span>
            </Button>
        ))}
    </div>
);

export default Homes;
