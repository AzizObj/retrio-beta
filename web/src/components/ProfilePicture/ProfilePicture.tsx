// Copyright (C) 2026 The Noir Authors

import React, { useId } from 'react';
import classNames from 'classnames';
import CASSETTES from 'stremio/common/cassettes';
import styles from './ProfilePicture.less';

// Where the whole picture lies when only a part of it is on the cover. The cover goes from 0 to 1.
export type Frame = { x: number, y: number, width: number, height: number };

type Props = {
    className?: string,
    cassette: number,
    picture?: string | null,
    frame?: Frame,
};

const SIDES = [8, 7, 6, 5, 4, 3, 2, 1];
const EDGE = 4.5;
const INSIDE = 83;

// A person: the cassette, or a cover with the person's own picture that the cassette looks out from behind.
const ProfilePicture = ({ className, cassette, picture, frame = { x: 0, y: 0, width: 1, height: 1 } }: Props) => {
    const id = useId();
    const { cassette: src, front, side, foot } = CASSETTES[cassette];

    if (!picture) return <img className={classNames(className, styles['profile-picture'])} src={src} alt={''} draggable={false} />;

    return (
        <svg className={classNames(className, styles['profile-picture'])} viewBox={'0 0 162 102'} preserveAspectRatio={'xMidYMax meet'} aria-hidden={true}>
            <defs>
                <linearGradient id={`${id}-front`} x1={'0'} y1={'0'} x2={'0'} y2={'1'}>
                    <stop offset={'0'} stopColor={front[0]} />
                    <stop offset={'.55'} stopColor={front[1]} />
                    <stop offset={'1'} stopColor={front[2]} />
                </linearGradient>
                <linearGradient id={`${id}-shade`} x1={'0'} x2={'1'}>
                    <stop offset={'0'} stopColor={'#000'} stopOpacity={'.5'} />
                    <stop offset={'1'} stopColor={'#000'} stopOpacity={'0'} />
                </linearGradient>
                <clipPath id={`${id}-inside`}><rect x={EDGE} y={EDGE} width={INSIDE} height={INSIDE} rx={6} /></clipPath>
            </defs>
            <image href={src} x={29.5} y={-5} width={142} height={108} />
            <rect x={92} y={14} width={15} height={78} fill={`url(#${id}-shade)`} />
            {SIDES.map((step) => <rect key={step} x={step * 0.8} y={step} width={92} height={92} rx={10} fill={step > 6 ? foot : side} />)}
            <rect width={92} height={92} rx={10} fill={`url(#${id}-front)`} />
            <g clipPath={`url(#${id}-inside)`}>
                <rect width={92} height={92} fill={'#1a1613'} />
                <image
                    href={picture}
                    x={EDGE + frame.x * INSIDE}
                    y={EDGE + frame.y * INSIDE}
                    width={frame.width * INSIDE}
                    height={frame.height * INSIDE}
                    preserveAspectRatio={'xMidYMid slice'}
                />
            </g>
        </svg>
    );
};

export default ProfilePicture;
