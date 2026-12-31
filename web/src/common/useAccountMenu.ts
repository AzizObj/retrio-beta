import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useCore } from 'stremio/core';
import useProfile from './useProfile';
import { useProfiles } from './useProfiles';
import { getAvatarOwner } from './CustomAvatar';
import useAvatar from './useAvatar';
import usePlayUrl from './usePlayUrl';
import useToast from './Toast/useToast';

const useAccountMenu = (onClose: () => void) => {
    const { t } = useTranslation();
    const { transport } = useCore();
    const profile = useProfile();
    const { currentProfile } = useProfiles();
    const { handlePlayUrl } = usePlayUrl();
    const toast = useToast();
    const { avatarUrl } = useAvatar({
        owner: getAvatarOwner(profile, currentProfile),
        profileAvatar: currentProfile?.avatar,
        profileGravatar: currentProfile?.gravatar,
        userAvatar: profile.auth?.user?.avatar,
    });
    const profileName = currentProfile?.name ?? profile.auth?.user.email ?? t('SETTINGS_ACCOUNT_GUEST');
    const showAddons = currentProfile?.canManageAddons !== false;

    const logout = useCallback(() => {
        transport.dispatch({ action: 'Ctx', args: { action: 'Logout' } });
        onClose();
    }, [transport, onClose]);
    const playClipboard = useCallback(async () => {
        onClose();
        try {
            const text = await navigator.clipboard.readText();
            if (!await handlePlayUrl(text)) {
                toast.show({ type: 'error', title: t('LINK_CLIPBOARD_ERROR'), timeout: 5000 });
            }
        } catch (error) {
            console.error(error);
        }
    }, [handlePlayUrl, toast, onClose, t]);

    return { profile, avatarUrl, profileName, showAddons, logout, playClipboard };
};

export default useAccountMenu;
