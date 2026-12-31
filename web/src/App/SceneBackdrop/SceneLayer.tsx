// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import classNames from 'classnames';
import { createPageBackground, getCalm, getParticleColor, getPicture, loadPicture, paintScene, readShades, type Look, type Shades } from 'stremio/common/CustomThemes';
import startParticles from './particles';
import { isWindowInUse, watchWindowInUse } from './windowInUse';
import styles from './SceneBackdrop.less';

type Props = {
    look: Look,
    // The light slowly grows and fades.
    moving: boolean,
    // Dust, snow, sparks or stars over the scene.
    particles: boolean,
};

const MAX_WIDTH = 2560;

const SceneLayer = ({ look: { palette, scene }, moving, particles }: Props) => {
    const layerRef = useRef<HTMLDivElement>(null);
    const pictureRef = useRef<HTMLCanvasElement>(null);
    const particlesRef = useRef<HTMLCanvasElement>(null);
    const [shades, setShades] = useState<Shades | null>(null);
    const picture = getPicture(scene);
    const inUse = useSyncExternalStore(watchWindowInUse, isWindowInUse);

    useEffect(() => {
        let active = true;
        loadPicture(scene)
            .then((image) => {
                if (active && image !== null) setShades(readShades(image, Math.min(MAX_WIDTH, screen.width * devicePixelRatio)));
            })
            .catch((error) => console.error('SceneBackdrop', error));
        return () => {
            active = false;
        };
    }, [scene]);

    useEffect(() => {
        if (shades === null) return;
        const frame = requestAnimationFrame(() => {
            if (pictureRef.current !== null) paintScene(pictureRef.current, shades, palette);
            layerRef.current?.style.setProperty('--calm', getCalm(shades, palette).toFixed(2));
        });
        return () => cancelAnimationFrame(frame);
    }, [shades, palette]);

    const kind = particles ? picture?.particles : undefined;
    const color = getParticleColor(palette);

    useEffect(() => {
        if (kind === undefined || particlesRef.current === null) return;
        return startParticles(particlesRef.current, kind, color);
    }, [kind, color]);

    const [x, y] = picture?.light ?? [0.85, 0.1];
    const light = { '--light-x': `${x * 100}%`, '--light-y': `${y * 100}%`, '--light-color': palette.accent } as React.CSSProperties;

    return (
        <div ref={layerRef} className={styles['layer']} style={{ background: createPageBackground(palette, scene) }}>
            {
                picture !== null &&
                    <div className={classNames(styles['frame'], { [styles['hard-lines']]: picture.hardLines })}>
                        <canvas ref={pictureRef} className={classNames(styles['picture'], { [styles['ready']]: shades !== null })} />
                    </div>
            }
            {
                scene !== 'plain' &&
                    <div
                        className={classNames(styles['light'], {
                            [styles['moving']]: moving,
                            [styles['resting']]: !inUse,
                        })}
                        style={light}
                    />
            }
            {
                kind !== undefined &&
                    <canvas ref={particlesRef} className={styles['particles']} />
            }
        </div>
    );
};

export default SceneLayer;
