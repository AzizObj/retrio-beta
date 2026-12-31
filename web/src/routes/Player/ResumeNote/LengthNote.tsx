// Copyright (C) 2026 The Noir Authors

import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import styles from './ResumeNote.less';

const DURATION = 20000;

type Props = {
    className?: string,
    // How many more than the film has. Less than 0 for a shorter one.
    minutes: number,
    onOtherSource: () => void,
    onDismiss: () => void,
};

// Says that the file is too long or too short to be the film, and leads to the other sources.
const LengthNote = ({ className, minutes, onOtherSource, onDismiss }: Props) => {
    const { t } = useTranslation();

    useEffect(() => {
        const timeout = setTimeout(onDismiss, DURATION);
        return () => clearTimeout(timeout);
    }, [onDismiss]);

    return (
        <div className={classNames(className, styles['resume-note'])} role={'status'}>
            <div className={styles['label']}>{t(minutes > 0 ? 'WATCH_FILE_LONGER' : 'WATCH_FILE_SHORTER', { count: Math.abs(minutes) })}</div>
            <Button className={styles['button']} onClick={onOtherSource}>{t('WATCH_OTHER_SOURCE')}</Button>
        </div>
    );
};

export default LengthNote;
