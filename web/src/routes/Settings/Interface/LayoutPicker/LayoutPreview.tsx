// Copyright (C) 2026 The Noir Authors

import React, { memo } from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import type { Layout } from 'stremio/common/CustomInterface';
import styles from './LayoutPicker.less';

type Props = {
    layout: Layout,
};

const TABS = ['home', 'discover', 'library', 'calendar', 'addons'];
const POSTERS = [0, 1, 2, 3, 4, 5];

const LayoutPreview = memo(({ layout }: Props) => (
    <div className={classNames(styles['layout-preview'], styles[layout])} aria-hidden={true}>
        <div className={styles['content']}>
            <div className={styles['hero']}>
                <div className={styles['set']}>
                    <span className={styles['hero-title']} />
                    <span className={styles['hero-button']} />
                </div>
            </div>
            <div className={styles['posters']}>
                {POSTERS.map((poster) => <span className={styles['poster']} key={poster} />)}
            </div>
        </div>
        <div className={styles['bar']}>
            {TABS.map((tab, index) => (
                <span className={classNames(styles['tab'], { [styles['active']]: index === 0 })} key={tab}>
                    <Icon className={styles['tab-icon']} name={tab} />
                    <span className={styles['tab-label']} />
                </span>
            ))}
        </div>
    </div>
));

LayoutPreview.displayName = 'LayoutPreview';

export default LayoutPreview;
