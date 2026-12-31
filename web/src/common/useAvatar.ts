// Copyright (C) 2017-2025 Smart code 203358507

import { useMemo } from 'react';
import CASSETTES from './cassettes';
import { getAvatarOwner, useCustomAvatar } from './CustomAvatar';
import getCassetteNumber from './getCassetteNumber';
import { getGravatarHashFromUrl, getGravatarUrl } from './gravatar';
import { useProfiles } from './useProfiles';
import useBrokenPicture from './useBrokenPicture';
import useProfile from './useProfile';

// The account may name one of the old pictures of Stremio. Their numbers are the numbers of our cassettes.
const STREMIO_AVATAR_PATTERN = /^https?:\/\/(?:www\.)?(?:stremio\.com|strem\.io)\/.*?(?:avatar-(\d+)\.png)?$/;

// The face of a cassette, for small round places.
export const getAvatarUrl = (avatar?: number | null): string => CASSETTES[getCassetteNumber(avatar)].face;

type Props = {
    owner?: string;
    profileAvatar?: number;
    profileGravatar?: string | null;
    userAvatar?: string;
};

type Result = {
    // What small places show: the picture alone, or the face of the cassette.
    avatarUrl: string;
    // What large places show: the cassette, and the picture it looks out from behind.
    cassette: number;
    picture: string | null;
};

export const useAvatar = ({ owner, profileAvatar, profileGravatar, userAvatar }: Props): Result => {
    const customAvatar = useCustomAvatar(owner);
    const gravatarUrl = getGravatarUrl(getGravatarHashFromUrl(profileGravatar ?? undefined));
    // Nobody has to be asked for a picture that is not shown.
    const gravatarBroken = useBrokenPicture(customAvatar === null ? gravatarUrl : null);

    return useMemo(() => {
        const oldAvatar = userAvatar?.match(STREMIO_AVATAR_PATTERN);
        const cassette = getCassetteNumber(profileAvatar ?? (oldAvatar?.[1] ? parseInt(oldAvatar[1], 10) : null));
        const userPicture = profileAvatar === undefined && userAvatar && !oldAvatar ? userAvatar : null;
        const picture = customAvatar ?? (gravatarBroken ? null : gravatarUrl) ?? userPicture;

        return { avatarUrl: picture ?? CASSETTES[cassette].face, cassette, picture };
    }, [customAvatar, gravatarUrl, gravatarBroken, profileAvatar, userAvatar]);
};

export const useCurrentProfileAvatar = (): Result => {
    const profile = useProfile();
    const { currentProfile } = useProfiles();

    return useAvatar({
        owner: getAvatarOwner(profile, currentProfile),
        profileAvatar: currentProfile?.avatar,
        profileGravatar: currentProfile?.gravatar,
    });
};

export default useAvatar;
