// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import { formatShortTime } from '../ControlBar/SeekBar/formatTime';
import styles from './SourceNote.less';

// Long enough to read once, then go back to the film.
const DURATION = 4000;

type Props = {
    className?: string,
    stream: Stream | null,
    time: number,
    // It can be another episode, and nobody has a better one.
    isDoubtful: boolean,
};

// Says once that the source stopped and another one like it plays now. It asks for nothing.
const SourceNote = ({ className, stream, time, isDoubtful }: Props) => {
    const { t } = useTranslation();
    const { key, state } = useLocation();
    const [seen, setSeen] = useState<string | null>(null);
    const open = stream !== null && state?.isOtherSource === true && seen !== key;

    useEffect(() => {
        if (!open) return;
        const timeout = setTimeout(() => setSeen(key), DURATION);
        return () => clearTimeout(timeout);
    }, [open, key]);

    if (!open) {
        return null;
    }

    return (
        <div key={key} className={classNames(className, styles['source-note'])} role={'status'}>
            <img src={require('../art/moment-source-switched.svg')} alt={''} />
            <div>
                <strong>{t('FILM_SOURCE')}</strong>
                <small>
                    {
                        isDoubtful ?
                            t('WATCH_NO_SURE_SOURCE')
                            :
                            state?.beginsAgain === true ?
                                t('WATCH_BEGAN_AGAIN')
                                :
                                typeof state?.lesserQuality === 'string' ?
                                    t('FILM_SOURCE_QUALITY', { time: formatShortTime(time), quality: state.lesserQuality })
                                    :
                                    t('FILM_SOURCE_TIME', { time: formatShortTime(time) })
                    }
                </small>
            </div>
        </div>
    );
};

export default SourceNote;
