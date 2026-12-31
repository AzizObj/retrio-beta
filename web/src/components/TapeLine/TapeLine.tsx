// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import styles from './TapeLine.less';

type Props = {
    className?: string,
    viewBox: string,
    // One drawing for a whole tape, more for one that is cut.
    paths: string[],
};

// A drawn tape: its shadow, its face, and the light on it. It turns with the reading direction.
const TapeLine = ({ className, viewBox, paths }: Props) => (
    <svg className={classNames(className, styles['tape-line'])} viewBox={viewBox} fill={'none'} strokeLinecap={'round'} strokeLinejoin={'round'} aria-hidden={true}>
        {(['under', 'band', 'light'] as const).map((part) => paths.map((path, index) => <path key={`${part}${index}`} className={styles[part]} d={path} />))}
    </svg>
);

export default TapeLine;
