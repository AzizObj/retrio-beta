// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import isPageCovered from 'stremio/common/closesFirst';
import { getSubtitleFontFamily, useSubtitleFontPicker } from 'stremio/common/SubtitleFonts';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import { Button } from 'stremio/components';
import styles from './FontPicker.less';

// Shows how the font draws both scripts, whatever the language of the interface is.
const SAMPLE = 'Aa Bb 123 · أبجد هوز';

type Props = {
    focusOnMount?: boolean,
    onClose: (event: React.MouseEvent) => void,
};

const FontList = ({ focusOnMount, onClose }: Props) => {
    const { t } = useTranslation();
    const { fonts, selected, busy, selectFont, importFonts } = useSubtitleFontPicker();
    const selectedId = selected?.id ?? null;
    const selectedRef = useRef<HTMLElement>(null);

    useEffect(() => {
        if (focusOnMount) selectedRef.current?.focus();
    }, []);

    useEffect(() => {
        selectedRef.current?.scrollIntoView({ block: 'nearest' });
    }, [selectedId]);

    // Escape leads back like the key above does. The player would close all of the drawer.
    const routeActive = useRouteActive();
    const headerRef = useRef<HTMLElement>(null);
    useEffect(() => {
        if (!routeActive) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || isPageCovered(headerRef.current)) return;
            event.preventDefault();
            event.stopPropagation();
            headerRef.current?.click();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [routeActive]);

    return (
        <div className={styles['font-list']}>
            <Button ref={headerRef} className={styles['header']} title={t('BACK')} onClick={onClose}>
                <Icon className={styles['icon']} name={'chevron-back'} />
                <div className={styles['title']}>{t('SETTINGS_SUBTITLES_FONT')}</div>
            </Button>
            <div className={styles['options']} role={'listbox'} aria-label={t('SETTINGS_SUBTITLES_FONT')}>
                {[null, ...fonts].map((font) => {
                    const active = (font?.id ?? null) === selectedId;
                    const name = font?.fullName ?? t('SETTINGS_VIDEO_MODE_DEFAULT');

                    return (
                        <Button
                            key={font?.id ?? 'default'}
                            ref={active ? selectedRef : null}
                            className={classNames(styles['option'], { [styles['selected']]: active })}
                            title={name}
                            role={'option'}
                            aria-selected={active}
                            onClick={() => selectFont(font)}
                        >
                            <div className={styles['info']}>
                                <div className={styles['name']} dir={'auto'}>{name}</div>
                                <div className={styles['sample']} style={{ fontFamily: font !== null ? getSubtitleFontFamily(font) : undefined }}>{SAMPLE}</div>
                            </div>
                            {active ? <div className={styles['dot']} /> : null}
                        </Button>
                    );
                })}
            </div>
            <Button className={styles['import']} disabled={busy} title={t('SUBTITLES_FONT_IMPORT')} onClick={importFonts}>
                <Icon className={styles['icon']} name={'add'} />
                <div>{t('SUBTITLES_FONT_IMPORT')}</div>
            </Button>
        </div>
    );
};

export default FontList;
