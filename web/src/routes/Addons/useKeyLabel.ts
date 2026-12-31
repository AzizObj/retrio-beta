// Copyright (C) 2026 The Noir Authors

import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { AddonKey } from './getKeys';

const LABELS: Record<AddonKey, string> = {
    configure: 'ADDON_CONFIGURE',
    install: 'ADDON_INSTALL',
    installed: 'ADDON_INSTALLED',
    remove: 'REMOVE_IT',
    share: 'ADDONS_SHARE',
};

// An installed one has settings. One that is not yet installed is configured to become one.
const useKeyLabel = (isMine: boolean) => {
    const { t } = useTranslation();
    return useCallback((key: AddonKey) => t(key === 'configure' && isMine ? 'SETTINGS' : LABELS[key]), [t, isMine]);
};

export default useKeyLabel;
