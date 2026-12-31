// Copyright (C) 2026 The Noir Authors

import React, { useLayoutEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import { decodePicture, isDecoded } from 'stremio/components/PeekCard/preparePeek';
import WidePicture from './WidePicture';
import styles from './Scene.less';

type Props = {
    className?: string,
    shadeClassName?: string,
    background?: string | null,
    poster?: string | null,
    // The side that the picture stands on. The words of the page are on the other one, or under it.
    side?: 'start' | 'end',
    // Only the colors of the picture, for the part of a page that lies beside it.
    lightOnly?: boolean,
    // A hidden scene keeps its picture, and asks for no other.
    visible?: boolean,
};

type Picture = { url: string | null, isPoster: boolean };
const EMPTY_PICTURE: Picture = { url: null, isPoster: false };

// The wide picture of a title. It is always there from edge to edge, never cut to the shape of its place: what it leaves of the
// place is filled with its own colors, and it melts into them. A tall poster gives only its colors.
// A new picture fades over the old one once it is decoded, and there are never more than two.
const Scene = ({ className, shadeClassName, background, poster, side = 'end', lightOnly = false, visible = true }: Props) => {
    const [layers, setLayers] = useState({ current: EMPTY_PICTURE, previous: null as Picture | null });

    useLayoutEffect(() => {
        if (!visible) return;
        let active = true;
        const show = (next: Picture) => {
            if (!active) return;
            setLayers(({ current, previous }) => current.url === next.url ?
                { current: next, previous } : { current: next, previous: current });
        };
        const decode = async () => {
            if (background) {
                await decodePicture(background);
                if (isDecoded(background)) {
                    show({ url: background, isPoster: false });
                    return;
                }
            }
            if (!active) return;
            if (poster) {
                await decodePicture(poster);
                if (isDecoded(poster)) {
                    show({ url: poster, isPoster: true });
                    return;
                }
            }
            show(EMPTY_PICTURE);
        };
        void decode();
        return () => {
            active = false;
        };
    }, [background, poster, visible]);

    // Without its motion the new picture is there at once, and nothing says when it has arrived.
    const enteringRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (layers.previous === null || !enteringRef.current || getComputedStyle(enteringRef.current).animationName !== 'none') return;
        setLayers(({ current }) => ({ current, previous: null }));
    }, [layers]);

    const { previous, current } = layers;
    return (
        <div className={classNames(className, styles['scene'], styles[side])} aria-hidden={true}>
            {[previous, current].map((layer, index) => layer && (
                <div
                    ref={index === 1 ? enteringRef : undefined}
                    key={layer.url ?? ''}
                    className={classNames(styles['layer'], { [styles['enter']]: index === 1, [styles['empty']]: layer.url === null && previous === null })}
                    onAnimationEnd={index === 1 ? () => {
                        setLayers((shown) => shown.current === layer && shown.previous ? { current: layer, previous: null } : shown);
                    } : undefined}
                >
                    {layer.url ? <img src={layer.url} className={styles['light']} alt={''} /> : null}
                    {layer.url && !layer.isPoster && !lightOnly ? <WidePicture url={layer.url} /> : null}
                </div>
            ))}
            <div className={classNames(shadeClassName, styles['shade'])} />
        </div>
    );
};

export default Scene;
