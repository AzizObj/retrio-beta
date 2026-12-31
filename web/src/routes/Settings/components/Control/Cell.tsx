// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import useSearchHit from '../useSearchHit';
import styles from './Control.less';

type Props = {
    className?: string,
    rowId?: string,
    label: string,
    description?: string,
    // half: two cells wide. full: a line of its own.
    span?: 'half' | 'full',
    style?: React.CSSProperties,
    children: React.ReactNode,
};

// A sunken window on the face of a unit: the name of the setting over what it is set to.
const Cell = ({ className, rowId, label, description, span, style, children }: Props) => {
    const { hit, place } = useSearchHit(rowId);

    return (
        <div className={classNames(className, styles['cell'], span && styles[span], { [styles['hit']]: hit })} style={style} role={'group'} aria-label={label} {...place}>
            <div className={styles['label']}>{label}</div>
            {children}
            {description && <p className={styles['description']}>{description}</p>}
        </div>
    );
};

export default Cell;
