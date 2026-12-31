// Copyright (C) 2026 The Noir Authors

import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import useToast from 'stremio/common/Toast/useToast';
import { useProfiles } from 'stremio/common/useProfiles';
import type { Fields } from './fields';

// Makes a profile on this device, and calls back when it is there. The form stays as it is when there is no room.
const useCreate = (onCreated: (id: string) => void) => {
    const { t } = useTranslation();
    const toast = useToast();
    const { createProfile } = useProfiles();
    const [saving, setSaving] = useState(false);

    const create = useCallback(async ({ name, ...fields }: Fields) => {
        setSaving(true);
        try {
            onCreated(await createProfile({ ...fields, name: name.trim() }));
        } catch (error) {
            console.error('useCreate', error);
            setSaving(false);
            toast.show({ type: 'error', title: t('PLACE_NO_ROOM'), timeout: 6000 });
        }
    }, [createProfile, onCreated, toast, t]);

    return { saving, create };
};

export default useCreate;
