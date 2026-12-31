// Copyright (C) 2026 The Noir Authors

import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from 'stremio/common';
import { getLook, identity, places, selectTheme, setOled, useCustomThemes } from 'stremio/common/CustomThemes';
import { Group, KeySwitch } from '../../components';
import FeaturedCard from './FeaturedCard';
import IdentityCard from './IdentityCard';
import styles from './ThemePicker.less';

const ThemePicker = () => {
    const { t } = useTranslation();
    const toast = useToast();
    const { theme: selected, oled } = useCustomThemes();

    const run = useCallback((action: () => void) => {
        try {
            action();
        } catch (error) {
            console.error('CustomThemes', error);
            toast.show({ type: 'error', title: t('THEME_SAVE_ERROR'), timeout: 6000 });
        }
    }, [toast, t]);

    return (
        <Group rowId={'theme'} title={t('THEME')} padded={true}>
            <div className={styles['theme-picker']} role={'radiogroup'} aria-label={t('THEME')}>
                <IdentityCard label={t(identity.name)} about={t(identity.about)} look={getLook(identity, oled)} selected={selected === identity} onClick={() => run(() => selectTheme(identity))} />
                {
                    places.map((theme) => (
                        <FeaturedCard
                            key={theme.id}
                            label={t(theme.name)}
                            about={t(theme.about)}
                            look={theme}
                            selected={theme === selected}
                            onClick={() => run(() => selectTheme(theme))}
                        />
                    ))
                }
            </div>
            {
                selected === identity &&
                    <KeySwitch className={styles['oled']} rowId={'oled'} label={t('THEME_OLED')} description={t('THEME_OLED_ABOUT')} checked={oled} onClick={() => run(() => setOled(!oled))} />
            }
        </Group>
    );
};

export default ThemePicker;
