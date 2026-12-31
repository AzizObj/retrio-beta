// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { formatEpisode } from 'stremio/common/format';
import Button from 'stremio/components/Button';
import Picture from 'stremio/components/Picture';
import { useNamesOf } from '../showNames';
import useOpen from './useOpen';
import styles from './Month.less';

type Props = {
    items: CalendarContentItem[],
    // The window shows the scene of the one under the pointer. A sheet has no window, so its rows have a picture.
    onPoint?: (index: number) => void,
    withPictures?: boolean,
};

// All the episodes of one day.
const Episodes = ({ items, onPoint, withPictures = false }: Props) => {
    const { t } = useTranslation();
    const open = useOpen();
    const names = useNamesOf(items);

    return (
        <div className={styles['episodes']}>
            {items.map(({ id, season, episode, background, poster, deepLinks }, index) => (
                <Button
                    key={`${id}/${season}/${episode}`}
                    className={styles['episode']}
                    onMouseEnter={() => onPoint?.(index)}
                    onFocus={() => onPoint?.(index)}
                    {...open(deepLinks.metaDetailsStreams)}
                >
                    {withPictures ? <span className={styles['frame']}><Picture className={styles['picture']} sources={[background, poster]} /></span> : null}
                    <span className={styles['show']} dir={'auto'}>{names[index]}</span>
                    <span className={styles['which']}>{formatEpisode({ season, episode }, t)}</span>
                </Button>
            ))}
        </div>
    );
};

export default Episodes;
