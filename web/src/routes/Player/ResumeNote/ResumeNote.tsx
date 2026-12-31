// Copyright (C) 2026 The Noir Authors

import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { formatShortTime } from '../ControlBar/SeekBar/formatTime';
import styles from './ResumeNote.less';

const DURATION = 8000;
// Nobody expects a video that they were in the middle of to begin again, so they get more time to find their place.
const LONG_DURATION = 20000;

type Props = {
    className?: string,
    time: number,
    // It began again, and the time is where the person was before.
    isAgain?: boolean,
    onPress: () => void,
    onDismiss: () => void,
};

// Says where the video goes on, and offers to start again. Or the other way around.
const ResumeNote = ({ className, time, isAgain = false, onPress, onDismiss }: Props) => {
    const { t } = useTranslation();
    const shortTime = formatShortTime(time);

    useEffect(() => {
        const timeout = setTimeout(onDismiss, isAgain ? LONG_DURATION : DURATION);
        return () => clearTimeout(timeout);
    }, [onDismiss, isAgain]);

    return (
        <div className={classNames(className, styles['resume-note'])}>
            <div className={styles['label']}>{isAgain ? t('WATCH_BEGAN_AGAIN') : t('WATCH_RESUMED', { time: shortTime })}</div>
            <Button className={styles['button']} onClick={onPress}>{isAgain ? t('WATCH_GO_ON_FROM', { time: shortTime }) : t('WATCH_START_OVER')}</Button>
        </div>
    );
};

export default ResumeNote;
