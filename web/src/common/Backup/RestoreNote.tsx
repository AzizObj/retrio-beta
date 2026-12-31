// Copyright (C) 2026 The Noir Authors

import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { toInterfaceLanguage } from 'stremio/common/offeredLanguages';
import useToast from 'stremio/common/Toast/useToast';
import useProfile from 'stremio/common/useProfile';
import { takeRestoreFailure } from '../OnDevice';

// The library of a backup comes in with the next start of the app, so only that start knows when it did not.
const RestoreNote = () => {
    const { t, i18n } = useTranslation();
    const { settings } = useProfile();
    const toast = useToast();
    // The words of a language come in a moment after the app.
    const isReady = i18n.language === toInterfaceLanguage(settings.interfaceLanguage);

    useEffect(() => {
        const failure = isReady ? takeRestoreFailure() : null;
        if (failure === null) return;
        toast.show({ type: 'error', title: t('BACKUP_NOT_RESTORED'), message: t(failure === 'of-account' ? 'BACKUP_OF_ACCOUNT' : 'BACKUP_NOT_RESTORED_DESC'), timeout: 15000 });
    }, [isReady]);

    return null;
};

export default RestoreNote;
