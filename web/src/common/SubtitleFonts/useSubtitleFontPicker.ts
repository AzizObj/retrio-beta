// Copyright (C) 2026 The Noir Authors

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettings, useToast } from 'stremio/common';
import pickFiles from 'stremio/common/pickFiles';
import type { SubtitleFont } from './database';
import { importFont, removeFont } from './fonts';
import type { FontError } from './parseFont';
import useSubtitleFonts from './useSubtitleFonts';

// Core's own default. The interface treats any value that is not an imported font as "Default".
const DEFAULT_FONT = 'Roboto';

// Shared by the settings page and the player, so a font chosen in one is the font of the other.
const useSubtitleFontPicker = () => {
    const { t } = useTranslation();
    const toast = useToast();
    const [settings, updateSettings] = useSettings();
    const { fonts, selected } = useSubtitleFonts(settings.subtitlesFont);
    const [busy, setBusy] = useState(false);

    // The settings can change while the file dialog is open, so the latest updater is the one to use.
    const updateSettingsRef = useRef(updateSettings);
    useEffect(() => {
        updateSettingsRef.current = updateSettings;
    }, [updateSettings]);

    const selectFont = (font: SubtitleFont | null) => {
        updateSettingsRef.current({ subtitlesFont: font?.id ?? DEFAULT_FONT });
    };

    const showError = (error: unknown, filename?: string) => {
        const code = (error as Partial<FontError>).code ?? 'invalid';
        toast.show({
            type: 'error',
            title: filename ?? t('SETTINGS_SUBTITLES_FONT'),
            message: t(`SUBTITLES_FONT_ERROR_${code.toUpperCase()}`),
            timeout: 6000,
        });
    };

    const importFonts = async () => {
        const files = await pickFiles('.ttf,.otf', true);
        if (files.length === 0) return;

        setBusy(true);
        let imported: SubtitleFont | null = null;
        for (const file of files) {
            try {
                imported = await importFont(file);
            } catch (error) {
                showError(error, file.name);
            }
        }
        setBusy(false);

        if (imported !== null) {
            selectFont(imported);
            toast.show({ type: 'success', title: t('SUBTITLES_FONT_IMPORTED'), message: imported.fullName, timeout: 4000 });
        }
    };

    const removeSelected = async () => {
        if (selected === null) return;
        try {
            await removeFont(selected.id);
            selectFont(null);
            toast.show({ type: 'success', title: t('SUBTITLES_FONT_REMOVED'), message: selected.fullName, timeout: 4000 });
        } catch (error) {
            showError(error);
        }
    };

    return { fonts, selected, busy, selectFont, importFonts, removeSelected };
};

export default useSubtitleFontPicker;
