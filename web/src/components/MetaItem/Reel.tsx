// Copyright (C) 2026 The Noir Authors

import React, { memo } from 'react';
import styles from './Reel.less';

type Props = {
    // How much of the title was watched, in percent.
    progress: number,
};

const TEETH = [0, 60, 120, 180, 240, 300];

// The reel of a cassette with the play sign in its eye. The tape around it is as long as what was watched.
const Reel = memo(({ progress }: Props) => (
    <span className={styles['reel']} aria-hidden={true}>
        <svg className={styles['tape']} viewBox={'0 0 64 64'}>
            <circle cx={32} cy={32} r={28} />
            <circle className={styles['watched']} cx={32} cy={32} r={28} pathLength={100} strokeDasharray={`${Math.min(progress, 100)} 100`} />
        </svg>
        <svg className={styles['hub']} viewBox={'0 0 64 64'}>
            <circle cx={32} cy={32} r={22.5} />
            {TEETH.map((turn) => <rect key={turn} x={29.4} y={8.6} width={5.2} height={7} rx={1.6} transform={`rotate(${turn} 32 32)`} />)}
        </svg>
        <svg className={styles['sign']} viewBox={'0 0 64 64'}>
            <path d={'M27.2 23.1c0-1.6 1.7-2.5 3-1.7l13 8.8c1.2.8 1.2 2.6 0 3.4l-13 8.9c-1.3.9-3 0-3-1.6z'} />
        </svg>
    </span>
));

Reel.displayName = 'Reel';

export default Reel;
