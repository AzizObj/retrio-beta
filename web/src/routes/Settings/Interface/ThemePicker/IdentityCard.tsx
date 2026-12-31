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

// The theme of the identity, wider than the others and with its name in the letters of the logo.
const IdentityCard = ({ label, about, look: { palette, scene }, selected, onClick }: Props) => (
    <Button
        className={classNames(styles['identity'], { [styles['selected']]: selected })}
        title={label}
        role={'radio'}
        aria-checked={selected}
        onClick={onClick}
    >
        <ScenePreview palette={palette} scene={scene} />
        <img className={styles['wordmark']} src={require('/assets/brand/wordmark.svg')} alt={''} draggable={false} />
        <div className={styles['about']} style={{ color: palette.text }}>
            <span>{about}</span>
            {selected && <Icon className={styles['check']} name={'checkmark'} />}
        </div>
    </Button>
);

export default IdentityCard;
