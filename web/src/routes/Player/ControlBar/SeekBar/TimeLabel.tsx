// Copyright (C) 2017-2026 Smart code 203358507

import React, { useMemo, useState } from 'react';
import classnames from 'classnames';
import { useTranslation } from 'react-i18next';
import useNow from 'stremio/common/useNow';
import { withPlainDigits } from 'stremio/common/format';
import Button from 'stremio/components/Button';
import { formatShortTime } from './formatTime';
import styles from './styles.less';

type Mode = 'duration' | 'remaining' | 'end';

type Props = {
    duration: number | null,
    currentTime: number | null,
    playbackSpeed: number | null,
};

const TimeLabel = ({ duration, currentTime, playbackSpeed }: Props) => {
    const format = formatShortTime;
    const { t, i18n } = useTranslation();
    const [mode, setMode] = useState<Mode>('remaining');
    const hasPlaybackSpeed = playbackSpeed !== null && Number.isFinite(playbackSpeed) && playbackSpeed > 0;
    const remainingTime = duration !== null && currentTime !== null && hasPlaybackSpeed ? Math.max(0, duration - currentTime) / playbackSpeed : duration !== null && currentTime !== null ? Math.max(0, duration - currentTime) : NaN;
    const canShowEndTime = duration !== null && duration > 0 && Number.isFinite(remainingTime);
    const showEndTime = mode === 'end' && canShowEndTime;
    const now = useNow(showEndTime, 1000);
    const formatter = useMemo(() => new Intl.DateTimeFormat(withPlainDigits(i18n.language), { hour: 'numeric', minute: '2-digit' }), [i18n.language]);
    const endTimeLabel = showEndTime ? t('PLAYER_CLOCK_ENDS_AT').replace('%s', formatter.format(now + Math.max(0, remainingTime))) : null;

    const cycleMode = () => {
        setMode((current) => {
            if (current === 'duration') return 'remaining';
            return current === 'remaining' && canShowEndTime ? 'end' : 'duration';
        });
    };

    const renderLabel = () => {
        if (endTimeLabel !== null) return <bdi>{endTimeLabel}</bdi>;
        if (mode === 'remaining' && Number.isFinite(remainingTime)) return '-' + format(remainingTime);
        return format(duration);
    };

    return (
        <Button onClick={cycleMode}>
            <div className={classnames(styles['label'], { [styles['end-time']]: endTimeLabel !== null })}>
                {renderLabel()}
            </div>
        </Button>
    );
};

export default TimeLabel;
