// Copyright (C) 2026 The Noir Authors

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettings, useToast } from 'stremio/common';
import pickFiles from 'stremio/common/pickFiles';
import { LIBRARY_TO_RESTORE } from '../OnDevice';
import { loadFonts } from '../SubtitleFonts/database';
import { importFont } from '../SubtitleFonts/fonts';
import { createBackup, joinSettings, readBackup, restoreEntries } from './backup';
import downloadBackup from './downloadBackup';

// The core writes the settings on its own time, and the page must not go away before that.
const SAVE_TIME = 1000;

const useBackup = () => {
    const { t } = useTranslation();
    const toast = useToast();
    const [settings, updateSettings] = useSettings();
    const [busy, setBusy] = useState(false);

    const show = (type: 'success' | 'error', title: string, message: string) => toast.show({ type, title: t(title), message: t(message), timeout: 6000 });

    const save = async () => {
        setBusy(true);
        try {
            downloadBackup(createBackup(settings, await loadFonts()));
            show('success', 'BACKUP_SAVED', 'BACKUP_SAVED_DESC');
        } catch (error) {
            console.error('Backup', error);
            show('error', 'BACKUP', 'BACKUP_SAVE_ERROR');
        }
        setBusy(false);
    };

    const restore = async () => {
        const [file] = await pickFiles('.json');
        if (file === undefined) return;

        setBusy(true);
        const backup = readBackup(await file.text().catch(() => ''));
        if (backup === null) {
            show('error', 'BACKUP', 'BACKUP_WRONG_FILE');
            setBusy(false);
            return;
        }
        try {
            for (const { fullName, data } of backup.fonts) await importFont(new File([data], fullName));
            restoreEntries({ ...backup.entries, [LIBRARY_TO_RESTORE]: JSON.stringify(backup.library) });
            updateSettings(joinSettings(settings, backup.settings));
            show('success', 'BACKUP_RESTORED', 'BACKUP_RESTORED_DESC');
            // Every part of the app reads what it saved only when it starts.
            setTimeout(() => window.location.reload(), SAVE_TIME);
        } catch (error) {
            console.error('Backup', error);
            show('error', 'BACKUP', 'BACKUP_RESTORE_ERROR');
            setBusy(false);
        }
    };

    return { busy, save, restore };
};

export default useBackup;
