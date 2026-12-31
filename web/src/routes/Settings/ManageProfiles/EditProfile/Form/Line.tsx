// Copyright (C) 2026 The Noir Authors

import React from 'react';
import styles from './Form.less';

type Props = {
    title: string,
    text: string,
    badge?: React.ReactNode,
    children: React.ReactNode,
};

const Line = ({ title, text, badge, children }: Props) => (
    <div className={styles['line']}>
        <div className={styles['words']}>
            <p className={styles['title']}>{title}{badge}</p>
            <p className={styles['text']}>{text}</p>
        </div>
        <div className={styles['line-keys']}>{children}</div>
    </div>
);

export default Line;
