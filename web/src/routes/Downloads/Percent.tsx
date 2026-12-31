// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import styles from './Percent.less';

type Props = {
    className?: string,
    value: number,
};

// The number and its sign keep their order in every language.
const Percent = ({ className, value }: Props) => (
    <span className={classNames(className, styles['percent'])} dir={'ltr'}>{value}<span className={styles['sign']}>%</span></span>
);

export default Percent;
