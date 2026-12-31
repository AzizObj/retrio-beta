// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import type { Look } from 'stremio/common/CustomThemes';
import ScenePreview from './ScenePreview';
import styles from './ThemePicker.less';

type Props = {
    label: string,
    about: string,
    look: Look,
    selected: boolean,
    onClick: () => void,
};

// A wide band with the whole scene.
const FeaturedCard = ({ label, about, look: { palette, scene }, selected, onClick }: Props) => (
    <Button
        className={classNames(styles['featured'], { [styles['selected']]: selected })}
        style={{ '--band-shade': palette.background, color: palette.text } as React.CSSProperties}
        title={label}
        role={'radio'}
        aria-checked={selected}
        onClick={onClick}
    >
        <ScenePreview palette={palette} scene={scene} />
        <div className={styles['featured-name']}>
            <span>{label}</span>
            {selected && <Icon className={styles['check']} name={'checkmark'} />}
        </div>
        <div className={styles['featured-about']}>{about}</div>
    </Button>
);

export default FeaturedCard;
