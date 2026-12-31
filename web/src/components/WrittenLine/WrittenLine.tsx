// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import useCutText from 'stremio/common/useCutText';
import styles from './WrittenLine.less';

type Props = {
    className?: string,
    // What is written in the line now.
    text: string,
    // The input.
    children: React.ReactNode,
};

// A line in large letters that get smaller as more is written. The same words lie unseen under the input, and the
// letters are as large as those have room for: see useCutText for "--lines", "--smallest-fit" and "--fit".
const WrittenLine = ({ className, text, children }: Props) => {
    const ref = useCutText<HTMLLabelElement>(text);

    return (
        <label ref={ref} className={classNames(className, styles['written-line'])}>
            {text}
            {children}
        </label>
    );
};

export default WrittenLine;
