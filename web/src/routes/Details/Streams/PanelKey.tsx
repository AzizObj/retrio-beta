// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import styles from './PanelKey.less';

type Props = {
    className?: string,
    icon: string,
    label: string,
    href?: string,
    onClick?: () => void,
};

// The way on from a list with no sources.
const PanelKey = ({ className, icon, label, href, onClick }: Props) => (
    <Button className={classNames(className, styles['key'])} title={label} href={href} onClick={onClick}>
        <Icon className={styles['icon']} name={icon} />
        <div className={styles['label']}>{label}</div>
    </Button>
);

export default PanelKey;
