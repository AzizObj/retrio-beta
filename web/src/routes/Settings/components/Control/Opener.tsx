// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import Cell from './Cell';
import styles from './Control.less';

type Props = {
    className?: string,
    rowId?: string,
    label: string,
    value: string,
    expanded: boolean,
    tabIndex?: number,
    onClick: (event: React.MouseEvent) => void,
};

// A window whose choice is too large for a list: it opens a dialog.
const Opener = ({ className, rowId, label, value, expanded, tabIndex, onClick }: Props) => (
    <Cell className={classNames(className, styles['window'])} rowId={rowId} label={label}>
        <div className={styles['menu']}>
            <Button role={'button'} aria-label={label} aria-haspopup={'dialog'} aria-expanded={expanded} tabIndex={tabIndex} onClick={onClick}>
                <span className={styles['value']}>{value}</span>
                <Icon className={styles['caret']} name={'chevron-forward'} />
            </Button>
        </div>
    </Cell>
);

export default Opener;
