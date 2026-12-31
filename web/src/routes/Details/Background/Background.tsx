// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import classNames from 'classnames';
import PageArt from 'stremio/components/PageArt';
import Scene from 'stremio/components/Scene';
import styles from './Background.less';

type Props = {
    className?: string,
    src: string | null | undefined,
};

const Background = ({ className, src }: Props) => (
    <PageArt>
        <div className={classNames(className, styles['background'])} aria-hidden={'true'}>
            {
                typeof src === 'string' && src.length > 0 ?
                    <Scene className={styles['image']} background={src} />
                    :
                    null
            }
            <div className={styles['tint']} />
        </div>
    </PageArt>
);

export default Background;
