// Copyright (C) 2026 The Noir Authors

import React, { memo, useEffect, useRef, useState } from 'react';
import { createPageBackground, loadPicture, paintScene, readShades, type Palette, type Scene, type Shades } from 'stremio/common/CustomThemes';
import styles from './ThemePicker.less';

type Props = {
    palette: Palette,
    scene: Scene,
};

const WIDTH = 1280;

// A small version of the scene, with the colors of the palette.
const ScenePreview = memo(({ palette, scene }: Props) => {
    const ref = useRef<HTMLCanvasElement>(null);
    const [shades, setShades] = useState<Shades | null>(null);

    useEffect(() => {
        let active = true;
        loadPicture(scene)
            .then((image) => {
                if (active) setShades(image !== null ? readShades(image, WIDTH) : null);
            })
            .catch((error) => console.error('ScenePreview', error));
        return () => {
            active = false;
        };
    }, [scene]);

    useEffect(() => {
        if (shades !== null && ref.current !== null) paintScene(ref.current, shades, palette);
    }, [shades, palette]);

    return (
        <div className={styles['scene-art']} style={{ background: createPageBackground(palette, scene) }} aria-hidden={true}>
            {shades !== null && <canvas ref={ref} className={styles['scene-picture']} />}
        </div>
    );
});

ScenePreview.displayName = 'ScenePreview';

export default ScenePreview;
