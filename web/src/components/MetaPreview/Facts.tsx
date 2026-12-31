// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import classNames from 'classnames';
import type { MetaLink } from 'stremio/common/useMetaLinks';
import Scores from './Scores';
import styles from './Facts.less';

type Props = {
    className?: string,
    items: (string | null | undefined)[],
    imdb: MetaLink | null,
    // The id, the name and the Stremio type of the title, for its scores. With an id they come without the IMDb link too.
    id?: string,
    title?: string,
    type?: string | null,
    // The scores are of the whole series, on the page of one of its episodes.
    ofSeries?: boolean,
    children?: React.ReactNode,
};

const Facts = ({ className, items, imdb, id, title = '', type = null, ofSeries = false, children }: Props) => {
    const facts = items.filter((item): item is string => typeof item === 'string' && item.length > 0);
    if (facts.length === 0 && imdb === null && id === undefined && !children) {
        return null;
    }

    return (
        <div className={classNames(className, styles['facts'])}>
            {
                facts.map((fact, index) => (
                    <div key={index} className={styles['fact']}>{fact}</div>
                ))
            }
            {
                imdb !== null || id !== undefined ? <Scores className={styles['of-facts']} imdb={imdb} id={id} title={title} type={type} ofSeries={ofSeries} /> : null
            }
            {children}
        </div>
    );
};

export default Facts;
