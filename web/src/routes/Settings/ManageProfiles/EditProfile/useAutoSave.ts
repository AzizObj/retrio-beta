// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import useToast from 'stremio/common/Toast/useToast';
import { useProfiles } from 'stremio/common/useProfiles';
import { findChanges, type Fields } from './fields';

const DELAY = 600;

// The changes of a profile are kept by themselves, a moment after the last one. What still waits when the page closes is
// kept then. "drop" is for a profile that goes away.
const useAutoSave = (profile: UserProfile | undefined, fields: Fields) => {
    const { t } = useTranslation();
    const toast = useToast();
    const { updateProfile } = useProfiles();
    const waiting = useRef<(() => void) | null>(null);
    const isDropped = useRef(false);

    useEffect(() => {
        const changes = profile !== undefined ? findChanges(profile, fields) : null;
        if (profile === undefined || changes === null || isDropped.current) {
            waiting.current = null;
            return;
        }

        const save = () => {
            waiting.current = null;
            if (isDropped.current) return;
            Promise.resolve(updateProfile(profile._id, changes.canManageAddons, changes.name, undefined, changes.avatar ?? undefined, changes.gravatarHash)).catch((error) => {
                console.error('EditProfile', error);
                toast.show({ type: 'error', title: t('PLAIN_NO_ROOM'), timeout: 6000 });
            });
        };
        waiting.current = save;
        const timeout = setTimeout(save, DELAY);
        return () => clearTimeout(timeout);
    }, [profile, fields, updateProfile, toast, t]);

    useEffect(() => () => waiting.current?.(), []);

    return useCallback(() => {
        isDropped.current = true;
        waiting.current = null;
    }, []);
};

export default useAutoSave;
