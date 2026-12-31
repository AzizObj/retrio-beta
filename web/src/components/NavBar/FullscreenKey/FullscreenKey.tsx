// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import { useFullscreen } from 'stremio/common/Fullscreen';
import styles from './FullscreenKey.less';

// It stands in the corner where windows have their own keys, on every page.
const FullscreenKey = () => {
    const { t } = useTranslation();
    const [fullscreen, requestFullscreen, exitFullscreen, , isSupported] = useFullscreen();
    const label = t(fullscreen ? 'EXIT_FULLSCREEN' : 'ENTER_FULLSCREEN');

    return isSupported ? (
        <Button className={styles['fullscreen-key']} title={`${label} (F11)`} aria-label={label} activateOnSpace={true} onClick={fullscreen ? exitFullscreen : requestFullscreen}>
            <Icon className={styles['icon']} name={fullscreen ? 'minimize' : 'maximize'} />
        </Button>
    ) : null;
};

export default FullscreenKey;
