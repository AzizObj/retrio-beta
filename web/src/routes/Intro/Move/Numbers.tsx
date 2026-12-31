// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import styles from './Numbers.less';

type Props = {
    profiles: number,
    films: number,
    series: number,
    others: number,
    started: number,
    marks: number,
    addons: number,
};

// They stand on the tape like an answer that somebody wrote there. What there is none of is left out.
const Numbers = ({ profiles, films, series, others, started, marks, addons }: Props) => {
    const { t } = useTranslation();
    const all: [string, number][] = [['MOVE_FILMS', films], ['MOVE_SERIES', series], ['MOVE_OTHERS', others], ['MOVE_STARTED', started], ['MOVE_ADDONS', addons]];
    const shown = all.filter(([, count]) => count > 0);
    // Nobody sees these titles in the library, so they are told only when there is nothing else.
    if (shown.length === 0 && marks > 0) shown.push(['MOVE_MARKS', marks]);
    if (profiles > 1) shown.unshift(['MOVE_PROFILES', profiles]);
    return (
        <dl className={styles['numbers']}>
            {shown.map(([label, count]) => (
                <div key={label} className={styles['number']}>
                    <dt>{t(label)}</dt>
                    <dd>{count}</dd>
                </div>
            ))}
        </dl>
    );
};

export default Numbers;
