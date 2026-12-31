// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useEffect, useRef, useState } from 'react';
import isTurned from 'stremio/common/isTurned';
import TapeLine from 'stremio/components/TapeLine';
import Person from './Person';
import { STEP, getTape } from './tape';
import styles from './People.less';

type Props = {
    profiles: UserProfile[],
    onChoose: (profile: UserProfile) => void,
};

// Everybody stands on one tape, and the one that is pointed at comes forward.
const People = ({ profiles, onChoose }: Props) => {
    const row = useRef<HTMLDivElement>(null);
    const [active, setActive] = useState(() => (profiles.find(({ selected }) => selected) ?? profiles[0])?._id);
    const { width, path } = getTape(profiles.length);

    // A long row starts at the person of now.
    useEffect(() => {
        row.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    }, []);

    const onPoint = useCallback((id: string, element: HTMLElement) => {
        setActive(id);
        element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }, []);

    const onWheel = useCallback((event: React.WheelEvent<HTMLDivElement>) => {
        if (event.deltaX === 0) event.currentTarget.scrollLeft += event.deltaY * (isTurned() ? -1 : 1);
    }, []);

    return (
        <div ref={row} className={styles['row']} style={{ '--row': width, '--step': STEP } as React.CSSProperties} onWheel={onWheel}>
            <div className={styles['people']} role={'list'}>
                <TapeLine className={styles['tape']} viewBox={`0 0 ${width} 200`} paths={[path]} />
                {profiles.map((profile) => <Person key={profile._id} profile={profile} alone={profiles.length === 1} active={profile._id === active} onPoint={onPoint} onChoose={onChoose} />)}
            </div>
        </div>
    );
};

export default People;
