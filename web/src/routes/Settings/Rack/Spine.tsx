// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import type { SettingsPage } from '../useSettingsPages';
import styles from './Rack.less';

type Props = {
    page: SettingsPage,
    summary?: string | null,
    isOpen?: boolean,
    // It was the open one a moment ago, so it goes back to its place.
    wasOpen?: boolean,
    onClick: (event: React.MouseEvent<HTMLDivElement>) => void,
};

// One section as the spine of a cassette.
const Spine = ({ page, summary, isOpen, wasOpen, onClick }: Props) => (
    <Button
        className={classNames(styles['spine'], { [styles['open']]: isOpen, [styles['back']]: wasOpen })}
        href={`#/settings/${page.id}`}
        title={page.label}
        data-page={page.id}
        aria-current={isOpen ? 'page' : undefined}
        onClick={onClick}
    >
        <div className={styles['label']}>
            <div className={styles['symbol']}>
                <Icon className={styles['icon']} name={page.icon} />
            </div>
            <div className={styles['text']}>
                <div className={styles['name']}>{page.label}</div>
                {summary ? <div className={styles['summary']}>{summary}</div> : null}
            </div>
        </div>
        <div className={styles['holes']}>
            <div className={styles['hole']} />
            <div className={styles['hole']} />
        </div>
    </Button>
);

export default Spine;
