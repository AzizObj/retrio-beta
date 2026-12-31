// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import styles from './LoadingLine.less';

type Props = {
    className?: string,
    active: boolean,
    label: string,
};

const LoadingLine = ({ className, active, label }: Props) => (
    <div className={classNames(className, styles['loading-line'], { [styles['active']]: active })} role={'status'} aria-label={active ? label : undefined} aria-hidden={!active} />
);

export default LoadingLine;
