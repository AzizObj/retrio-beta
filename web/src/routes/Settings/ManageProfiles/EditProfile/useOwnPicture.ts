// Copyright (C) 2026 The Noir Authors

import { useCallback, useState } from 'react';
import { removeCustomAvatar, saveCustomAvatar, useCustomAvatar } from 'stremio/common/CustomAvatar';

// The person's own picture. A profile that is not made yet has no name to keep it under, so it waits here.
const useOwnPicture = (profileId?: string) => {
    const kept = useCustomAvatar(profileId);
    const [waiting, setWaiting] = useState<string | null>(null);

    const onUse = useCallback((picture: string) => {
        if (profileId !== undefined) saveCustomAvatar(profileId, picture);
        else setWaiting(picture);
    }, [profileId]);

    const onRemove = useCallback(() => {
        if (profileId !== undefined) removeCustomAvatar(profileId);
        else setWaiting(null);
    }, [profileId]);

    return { picture: profileId !== undefined ? kept : waiting, onUse, onRemove };
};

export default useOwnPicture;
