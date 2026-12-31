// Copyright (C) 2017-2026 Smart code 203358507

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { getAvatarOwner } from 'stremio/common/CustomAvatar';
import { useAvatar } from 'stremio/common/useAvatar';
import { useProfiles } from 'stremio/common/useProfiles';

const useIdentity = (profile: Profile) => {
    const { t } = useTranslation();
    const { currentProfile } = useProfiles();

    const avatarOwner = getAvatarOwner(profile, currentProfile);
    const { avatarUrl, cassette } = useAvatar({
        owner: avatarOwner,
        profileAvatar: currentProfile?.avatar,
        profileGravatar: currentProfile?.gravatar,
        userAvatar: profile.auth?.user?.avatar,
    });

    const name = useMemo(() => {
        if (profile.auth && currentProfile?.isMaster) return profile.auth.user.email;

        return currentProfile?.name ?? t('SETTINGS_ACCOUNT_GUEST');
    }, [t, profile.auth, currentProfile?.name, currentProfile?.isMaster]);

    return { name, avatarUrl, cassette, avatarOwner, currentProfile };
};

export default useIdentity;
