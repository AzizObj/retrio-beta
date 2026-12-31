// Copyright (C) 2026 The Noir Authors

import React from 'react';
import SharpPicture from 'stremio/components/Picture/SharpPicture';
import styles from './Scene.less';

type Props = {
    url: string,
};

// The whole wide picture of a title, as large as its place takes it.
const WidePicture = ({ url }: Props) => (
    <div className={styles['picture']}>
        <SharpPicture url={url} />
    </div>
);

export default WidePicture;
