// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { useSettings } from 'stremio/common';
import { useSubtitleFonts } from 'stremio/common/SubtitleFonts';
import { Button } from 'stremio/components';
import styles from './FontPicker.less';

type Props = {
    className?: string,
    disabled?: boolean,
    focusOnMount?: boolean,
    onClick: (event: React.MouseEvent) => void,
};

const FontButton = ({ className, disabled, focusOnMount, onClick }: Props) => {
    const { t } = useTranslation();
    const [settings] = useSettings();
    const { selected, fontFamily } = useSubtitleFonts(settings.subtitlesFont);
    const buttonRef = useRef<HTMLElement>(null);
    const name = selected?.fullName ?? t('SETTINGS_VIDEO_MODE_DEFAULT');

    useEffect(() => {
        if (focusOnMount) buttonRef.current?.focus();
    }, []);

    return (
        <div className={classNames(className, styles['font-button'], { [styles['disabled']]: disabled })}>
            <div className={styles['label']}>{t('SETTINGS_SUBTITLES_FONT')}</div>
            <Button ref={buttonRef} className={styles['value']} title={name} disabled={disabled} tabIndex={disabled ? -1 : 0} onClick={onClick}>
                <div className={styles['name']} style={{ fontFamily }} dir={'auto'}>{disabled ? '--' : name}</div>
                <Icon className={styles['icon']} name={'chevron-forward'} />
            </Button>
        </div>
    );
};

export default FontButton;
