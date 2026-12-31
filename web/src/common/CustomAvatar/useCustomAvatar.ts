// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';
import { getCustomAvatar, subscribe } from './customAvatars';

const GUEST = 'guest';

// Each account, each profile inside an account and each person of this device has a picture of their own.
const getAvatarOwner = (profile: Profile, currentProfile?: UserProfile) => {
    return currentProfile?._id ?? profile.auth?.user._id ?? GUEST;
};

const useCustomAvatar = (owner?: string) => {
    return useSyncExternalStore(subscribe, () => owner !== undefined ? getCustomAvatar(owner) : null);
};

export { getAvatarOwner };
export default useCustomAvatar;
