// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import { usePosters, withoutOldPicture } from 'stremio/common/Films';
import getTint from 'stremio/common/getTint';
import type { Shown } from '../describe';
import KeptPicture from '../KeptPicture';
import styles from './Cover.less';

type Props = {
    className?: string,
    download: Shown,
    name: string,
    children?: React.ReactNode,
};

// The poster. A film without one has a quiet color with its name.
const Cover = ({ className, download: { id, film, poster }, name, children }: Props) => {
    const [own] = usePosters(film, film.poster) ?? [];

    return (
        <div className={classNames(className, styles['cover'])} style={{ '--tint': getTint(id) } as React.CSSProperties}>
            {film.poster || own ? null : <span className={styles['plain']} dir={'auto'} aria-hidden={true}>{name}</span>}
            <KeptPicture className={styles['poster']} kept={poster} source={withoutOldPicture(film.poster)} better={own} />
            {children}
        </div>
    );
};

export default Cover;
