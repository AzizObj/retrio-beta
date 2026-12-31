// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import styles from './styles.less';

type Props = {
    // Positions are fractions of the full length, independent of the units of the recording.
    progress: number,
    buffered?: number,
    gaps?: number[],
    handle?: boolean,
    // Where the mouse points. The cassette goes there, and the played part stays.
    pointed?: number | null,
    className?: string,
};

const fraction = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(value, 1)) : 0;

export const Cassette = ({ className }: { className?: string }) => (
    <img className={className} src={require('./tape-handle.svg')} draggable={false} alt={''} />
);

const Tape = ({ progress, buffered = 0, gaps = [], handle = true, pointed = null, className }: Props) => {
    const played = fraction(progress);
    const place = pointed === null ? played : fraction(pointed);
    // It glides to the mouse and back again, and otherwise moves with the film.
    const [glides, setGlides] = React.useState(false);
    if (pointed !== null && !glides) setGlides(true);
    const onArrived = () => {
        if (pointed === null) setGlides(false);
    };
    return (
        <div dir={'ltr'} className={className} style={{ overflow: 'visible' }} aria-hidden={'true'}>
            <div className={styles['tape']}>
                <div className={styles['buffered']} style={{ transform: `scaleX(${fraction(buffered)})` }} />
                <div className={styles['played']} style={{ transform: `scaleX(${played})` }} />
                {gaps.map((position, index) => position > 0 && position < 1 ?
                    <div key={index} className={styles['gap']} style={{ insetInlineStart: `${position * 100}%` }} /> : null)}
                {handle && <div className={classNames(styles['place'], { [styles['glides']]: glides })} style={{ transform: `translateX(${place * 100}%)` }} onTransitionEnd={onArrived}>
                    <div className={styles['handle']}><Cassette className={styles['cassette']} /></div>
                </div>}
            </div>
        </div>
    );
};

export default Tape;
