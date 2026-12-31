// Copyright (C) 2026 The Noir Authors

import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from 'stremio/common';
import { setExtra, useExtra, type Extra } from 'stremio/common/PlayerExtras';

const useExtraToggle = (extra: Extra) => {
    const { t } = useTranslation();
    const toast = useToast();
    const checked = useExtra(extra);

    const onClick = useCallback(() => {
        try {
            setExtra(extra, !checked);
        } catch (error) {
            toast.show({ type: 'error', title: t('UI_SAVE_ERROR'), timeout: 4000 });
            console.error('PlayerExtras', error);
        }
    }, [extra, checked, t, toast]);

    return { checked, onClick };
};

export default useExtraToggle;
