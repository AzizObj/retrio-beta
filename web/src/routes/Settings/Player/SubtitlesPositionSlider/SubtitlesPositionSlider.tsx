// Copyright (C) 2026 The Noir Authors

import React from 'react';
import styles from './SubtitlesPositionSlider.less';

type Props = {
    label: string,
    value: number,
    onSlide: (value: number) => void,
    onComplete: () => void,
};

const MINIMUM = 0;
const MAXIMUM = 100;

const SubtitlesPositionSlider = ({ label, value, onSlide, onComplete }: Props) => {
    // Left and right would otherwise move the focus to another control (spatial navigation).
    const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        event.stopPropagation();
        onSlide(Math.min(MAXIMUM, Math.max(MINIMUM, value + (event.key === 'ArrowRight' ? 1 : -1))));
    };

    return (
        <div className={styles['position-slider']}>
            <input
                className={styles['input']}
                style={{ '--position': `${value}%` } as React.CSSProperties}
                type={'range'}
                min={MINIMUM}
                max={MAXIMUM}
                step={1}
                value={value}
                aria-label={label}
                aria-valuetext={`${value}%`}
                onChange={(event) => onSlide(event.currentTarget.valueAsNumber)}
                onKeyDown={onKeyDown}
                onPointerUp={onComplete}
                onPointerCancel={onComplete}
                onKeyUp={onComplete}
                onBlur={onComplete}
            />
            <div className={styles['value']}>{`${value}%`}</div>
        </div>
    );
};

export default SubtitlesPositionSlider;
