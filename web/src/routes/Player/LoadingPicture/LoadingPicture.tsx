// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import SharpPicture from 'stremio/components/Picture/SharpPicture';
import styles from './LoadingPicture.less';

type Props = {
    className?: string,
    url: string | null | undefined,
};

// The picture of a title over the whole window, from the press on play until the film is there. The page of the title shows it
// while a source is chosen and the player shows it after that, so it has to be the same one in both.
const LoadingPicture = ({ className, url }: Props) => (
    <div className={classNames(className, styles['loading-picture'])} aria-hidden={true}>
        {url ? <div className={styles['dim']}><SharpPicture url={url} atOnce={true} /></div> : null}
    </div>
);

export default LoadingPicture;
