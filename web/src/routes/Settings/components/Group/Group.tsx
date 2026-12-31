// Copyright (C) 2017-2026 Smart code 203358507
// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import styles from './Group.less';

type Props = {
    className?: string,
    rowId?: string,
    title?: string,
    description?: string,
    // What is in it is one piece, not cells.
    padded?: boolean,
    // Two of them share a line.
    small?: boolean,
    children: React.ReactNode,
};

// A unit of the rack: a metal face with its name on it, and the keys and windows of what it does.
const Group = ({ className, rowId, title, description, padded, small, children }: Props) => {
    return (
        <section className={classNames(className, styles['group'])} aria-label={title} data-row={rowId} data-unit={small ? 'small' : undefined}>
            {
                title &&
                    <div className={styles['heading']}>
                        <h2 className={styles['title']}>{title}</h2>
                        <span className={styles['grille']} aria-hidden={true} />
                    </div>
            }
            {
                description &&
                    <p className={styles['description']} dir={'auto'}>{description}</p>
            }
            <div className={classNames(styles['card'], { [styles['padded']]: padded })}>
                {children}
            </div>
        </section>
    );
};

export default Group;
