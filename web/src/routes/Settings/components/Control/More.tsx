// Copyright (C) 2026 The Noir Authors

import React, { useContext, useEffect, useState } from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import SearchHitContext from '../../SearchHitContext';
import styles from './Control.less';

type Props = {
    label: string,
    // What is in it, so that a search can open it.
    rowIds: string[],
    children: React.ReactNode,
};

// What few people change waits behind one line, and the line says what it is.
const More = ({ label, rowIds, children }: Props) => {
    const hit = useContext(SearchHitContext);
    const [open, setOpen] = useState(false);
    const isHit = hit !== null && rowIds.includes(hit);
    const isOpen = open || isHit;

    useEffect(() => {
        if (isHit) setOpen(true);
    }, [isHit]);

    return (
        <React.Fragment>
            <Button className={classNames(styles['more'], { [styles['open']]: isOpen })} role={'button'} aria-expanded={isOpen} activateOnSpace={true} onClick={() => setOpen(!isOpen)}>
                {label}
                <Icon className={styles['caret']} name={'chevron-down'} />
            </Button>
            {isOpen && children}
        </React.Fragment>
    );
};

export default More;
