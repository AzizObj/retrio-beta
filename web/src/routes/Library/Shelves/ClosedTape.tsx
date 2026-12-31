// Copyright (C) 2026 The Noir Authors

import React, { memo } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { formatShortTimeLeft } from 'stremio/common/format';
import { useName, usePosters } from 'stremio/common/Films';
import useCutText from 'stremio/common/useCutText';
import Button from 'stremio/components/Button';
import Case from 'stremio/components/Case';
import type { LibCard } from 'stremio/components/LibItem/toPreview';
import useWatchCard from 'stremio/components/LibItem/useWatchCard';
import styles from './Shelves.less';

const MOST_NEW = 99;

type Props = {
    item: LibCard,
    episodes?: NotificationItem[],
    shift: number,
    isOpen: boolean,
    // It slid past the end of the shelf.
    isOut: boolean,
    onRest: (id: string) => void,
    onLeave: () => void,
    onOpen: (id: string, focused: boolean) => void,
};

// A tape that stands on the shelf: its whole poster, and under it the label with its name and how much of it is left.
const ClosedTape = memo(({ item, episodes, shift, isOpen, isOut, onRest, onLeave, onOpen }: Props) => {
    const { t } = useTranslation();
    const name = useName({ id: item._id, type: item.type, name: item.name });
    const posters = usePosters({ id: item._id, type: item.type }, item.poster);
    const ref = useCutText<HTMLSpanElement>(name);
    const { percent, minutesLeft, label } = useWatchCard(item, item._id, episodes);
    const left = percent > 0 ? minutesLeft !== null ? formatShortTimeLeft(minutesLeft, t) : label : null;
    const isWatched = percent === 0 && item.watched;
    // Tapes that slide under a mouse that stands still are not pointed at.
    const onMouseMove = ({ movementX, movementY }: React.MouseEvent) => {
        if (movementX !== 0 || movementY !== 0) onRest(item._id);
    };
    const newCount = Math.min(episodes?.length ?? 0, MOST_NEW);

    return (
        <Button
            className={classNames(styles['tape'], { [styles['hidden']]: isOpen, [styles['out']]: isOut })}
            style={{ '--shift': `${shift}px` } as React.CSSProperties}
            tabIndex={isOpen ? -1 : 0}
            aria-label={[name, left, isWatched ? t('LIBRARY_WATCHED') : null].filter(Boolean).join(', ')}
            onMouseMove={onMouseMove}
            onMouseLeave={onLeave}
            onFocus={() => onOpen(item._id, true)}
            onClick={() => onOpen(item._id, false)}
        >
            <span className={styles['front']}>
                <Case sources={posters} />
                {newCount > 0 ? <span className={styles['new']}>{newCount}</span> : null}
            </span>
            <span className={styles['foot']}>
                <span ref={ref} className={styles['name']} dir={'auto'}>{name}</span>
                <span className={styles['state']}>
                    {left !== null ? <span className={styles['left']}>{left}</span> : null}
                    {isWatched ? <span className={styles['left']}><Icon className={styles['check']} name={'checkmark'} />{t('LIBRARY_WATCHED')}</span> : null}
                    {percent > 0 ? <span className={styles['progress']}><span className={styles['played']} style={{ transform: `scaleX(${percent / 100})` }} /></span> : null}
                </span>
            </span>
        </Button>
    );
});

ClosedTape.displayName = 'ClosedTape';

export default ClosedTape;
