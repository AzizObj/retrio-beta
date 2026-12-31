// Copyright (C) 2026 The Noir Authors

import React, { forwardRef, memo } from 'react';
import icons from './icons.json';
import retrio from './retrio.json';

type Props = {
    className?: string,
    name: string,
};

// The lines and the solid parts.
type Drawn = [string, string];
type Kept = { viewBox: string, paths: { d: string, style: React.CSSProperties }[] };

// The drawings of the Retrio identity come before the older ones of tools/brand/icons.py. A line has one width and
// round ends in both, so they look like one set.
const DRAWN = { ...icons.drawn, ...retrio } as unknown as Record<string, Drawn | undefined>;
const KEPT = icons.kept as unknown as Record<string, Kept | undefined>;

const LINE: React.CSSProperties = { fill: 'none', stroke: 'currentcolor', strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round' };
const SOLID: React.CSSProperties = { fill: 'currentcolor', fillRule: 'evenodd' };

// They lead back and on, so they turn with the page: see App/styles.less.
const TURNS = ['chevron-back', 'chevron-forward', 'arrow-back'];

// The symbols of this build. Webpack gives this file to everyone who asks for
// '@stremio/stremio-icons/react', so the rest of the code stays the same as the official one.
const Icon = memo(forwardRef<SVGSVGElement, Props>(({ className, name }, ref) => {
    const drawn = DRAWN[name];
    if (drawn !== undefined) {
        const [line, solid] = drawn;
        return (
            <svg ref={ref} className={className} viewBox={'0 0 24 24'} data-turns={TURNS.includes(name) || undefined}>
                {line !== '' && <path d={line} style={LINE} />}
                {solid !== '' && <path d={solid} style={SOLID} />}
            </svg>
        );
    }

    const kept = KEPT[name];
    return kept === undefined ? null : (
        <svg ref={ref} className={className} viewBox={kept.viewBox}>
            {kept.paths.map(({ d, style }, index) => <path key={index} d={d} style={style} />)}
        </svg>
    );
}));

Icon.displayName = 'Icon';

export default Icon;
