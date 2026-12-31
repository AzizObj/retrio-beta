// Copyright (C) 2026 The Noir Authors

import React, { useId } from 'react';
import classNames from 'classnames';
import styles from './BigTape.less';

type Props = {
    className?: string,
    // How thick the tape is on the reel that empties and on the one that fills, in the units of the drawing.
    reels: [number, number],
    // What stands on the paper label. The window with the reels lies over it.
    children?: React.ReactNode,
};

const SCREWS = [[12, 13], [388, 13], [12, 240], [388, 240], [200, 222]];
const TEETH = [30, 90, 150, 210, 270, 330];
const HUBS = [128, 272];
const MIDDLE = 151;

// A cassette without a face, 400 by 253.6 in its own units. "--k" is how big one of them is drawn. It never turns with
// the reading direction.
const BigTape = ({ className, reels: [emptying, filling], children }: Props) => {
    const id = useId();
    const paper = `${id}-paper`;
    const glass = `${id}-glass`;
    const pane = `${id}-pane`;

    return (
        <div className={classNames(className, styles['big-tape'])}>
            <svg className={styles['drawing']} viewBox={'0 0 400 253.6'} aria-hidden={true}>
                <defs>
                    <linearGradient id={paper} x1={0} y1={0} x2={0} y2={1}>
                        <stop className={styles['paper-top']} offset={0} />
                        <stop className={styles['paper-middle']} offset={0.55} />
                        <stop className={styles['paper-bottom']} offset={1} />
                    </linearGradient>
                </defs>
                <path className={styles['foot']} d={'M84 253.6l12-42q2-6 8-6h192q6 0 8 6l12 42z'} />
                <path className={styles['foot-edge']} d={'M96.5 211q2-5.5 7.5-5.5h192q5.5 0 7.5 5.5'} />
                <g className={styles['holes']}>
                    <circle cx={138} cy={233} r={7} />
                    <circle cx={262} cy={233} r={7} />
                    <rect x={164} y={236} width={10} height={9} rx={2} />
                    <rect x={226} y={236} width={10} height={9} rx={2} />
                </g>
                {SCREWS.map(([x, y]) => (
                    <g key={`${x}/${y}`} transform={`translate(${x} ${y})`}>
                        <circle className={styles['deep']} r={4.6} />
                        <circle className={styles['screw']} r={3.5} />
                        <path className={styles['cross']} d={'M-2.4 0h4.8M0-2.4v4.8'} />
                    </g>
                ))}
                <rect x={22} y={18} width={356} height={172} rx={9} fill={`url(#${paper})`} />
                <rect className={styles['paper-edge']} x={22.5} y={18.5} width={355} height={171} rx={8.5} />
            </svg>
            {children}
            <svg className={styles['drawing']} viewBox={'0 0 400 253.6'} aria-hidden={true}>
                <defs>
                    <linearGradient id={glass} x1={0} y1={0} x2={1} y2={1}>
                        <stop className={styles['shine']} offset={0} stopOpacity={0.2} />
                        <stop className={styles['shine']} offset={0.34} stopOpacity={0.03} />
                        <stop className={styles['shine']} offset={0.36} stopOpacity={0} />
                    </linearGradient>
                    <clipPath id={pane}>
                        <rect x={150.5} y={136} width={99} height={30} rx={4} />
                    </clipPath>
                </defs>
                <rect className={styles['window']} x={96.5} y={128} width={207} height={46} rx={23} />
                <g clipPath={`url(#${pane})`}>
                    <rect className={styles['behind']} x={100} y={128} width={200} height={46} />
                    {[emptying, filling].map((radius, index) => (
                        <g key={index} className={styles['reel']}>
                            <circle cx={HUBS[index]} cy={MIDDLE} r={radius} />
                            {[0.89, 0.74].map((part) => <circle key={part} className={styles['turn']} cx={HUBS[index]} cy={MIDDLE} r={radius * part} />)}
                        </g>
                    ))}
                </g>
                <rect className={styles['pane']} x={150.5} y={136} width={99} height={30} rx={4} fill={`url(#${glass})`} />
                {HUBS.map((x) => (
                    <g key={x} transform={`translate(${x} ${MIDDLE})`}>
                        <circle className={styles['hub']} r={15.5} />
                        <circle className={styles['deep']} r={9.9} />
                        {TEETH.map((angle) => <rect key={angle} className={styles['tooth']} x={-1.7} y={-11.2} width={3.4} height={4.6} rx={1} transform={`rotate(${angle})`} />)}
                    </g>
                ))}
            </svg>
        </div>
    );
};

export default BigTape;
