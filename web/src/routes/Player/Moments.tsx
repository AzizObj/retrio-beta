// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import { formatTimeLeft } from 'stremio/common/format';
import type { PlaybackClock } from './playbackClock';
import styles from './Moments.less';

type Jump = { offset: number };

export const JumpNote = ({ jump }: { jump: Jump | null }) => {
    const [shown, setShown] = useState<Jump | null>(null);
    useEffect(() => {
        if (!jump) return;
        setShown(jump);
        const timer = setTimeout(() => setShown(null), 700);
        return () => clearTimeout(timer);
    }, [jump]);
    if (!shown) return null;
    const forward = shown.offset > 0;
    return (
        <div dir={'ltr'} data-jump={true} className={classNames(styles['jump'], { [styles['forward']]: forward })}>
            <img src={require('./art/moment-jump-back.svg')} alt={''} />
            <bdi>{forward ? '+' : ''}{shown.offset / 1000}</bdi>
        </div>
    );
};

export const Paused = ({ clock, duration }: { clock: PlaybackClock, duration: number | null }) => {
    const { t } = useTranslation();
    const [show, setShow] = useState(false);
    const time = React.useSyncExternalStore(clock.subscribe, clock.time);
    useEffect(() => {
        const timer = setTimeout(() => setShow(true), 600);
        return () => clearTimeout(timer);
    }, []);
    if (!show) return null;
    return (
        <div className={styles['veil']}>
            <div className={styles['paused']}>
                <img src={require('./art/moment-paused.svg')} alt={''} />
                <div>
                    <strong>{t('FILM_PAUSED')}</strong>
                    {duration && time !== null ? <small>{formatTimeLeft(Math.max(0, Math.round((duration - time) / 60000)), t)}</small> : null}
                </div>
            </div>
        </div>
    );
};
