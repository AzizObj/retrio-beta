// Copyright (C) 2026 The Noir Authors

import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import useToast from 'stremio/common/Toast/useToast';

// Runs a change of the interface, and says so when this device cannot save it.
const useInterfaceChange = () => {
    const { t } = useTranslation();
    const toast = useToast();

    return useCallback((change: () => void) => {
        try {
            change();
        } catch (error) {
            console.error('CustomInterface', error);
            toast.show({ type: 'error', title: t('UI_SAVE_ERROR'), timeout: 6000 });
        }
    }, [toast, t]);
};

export default useInterfaceChange;
