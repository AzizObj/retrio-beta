// Copyright (C) 2026 The Noir Authors

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import useRating from 'stremio/common/useRating';
import type { GroupsProps } from '../Actions/Groups';

type DeckKey = {
    id: string,
    icon: string,
    label: string,
    // Only for what is switched on and off.
    on?: boolean,
    disabled?: boolean,
    // It is known in a moment, so it keeps its look and only does nothing yet.
    pending?: boolean,
    href?: string,
    onClick?: () => void,
};

type Options = GroupsProps & {
    trailerHref: string | null,
    // Null when the title has no address to share.
    onShare: (() => void) | null,
};

// What a person does with a title besides watching it, the most used first.
const useDeckKeys = ({ trailerHref, inLibrary, onToggleLibrary, watched, onToggleWatched, ratingInfo = null, onShare }: Options): DeckKey[] => {
    const { t } = useTranslation();
    const { onLiked, onLoved, liked, loved } = useRating(ratingInfo ?? undefined);
    const pending = ratingInfo?.type === 'Loading';
    const disabled = ratingInfo?.type === 'Err';

    return useMemo(() => [
        ...(trailerHref !== null ? [{ id: 'trailer', icon: 'trailer', label: t('TRAILER'), href: trailerHref }] : []),
        {
            id: 'library',
            icon: inLibrary ? 'remove-from-library' : 'add-to-library',
            label: t(inLibrary ? 'REMOVE_FROM_LIB' : 'ADD_TO_LIB'),
            on: inLibrary,
            onClick: onToggleLibrary,
        },
        {
            id: 'watched',
            icon: 'eye',
            label: t(watched ? 'CTX_MARK_UNWATCHED' : 'CTX_MARK_WATCHED'),
            on: watched === true,
            onClick: onToggleWatched,
        },
        ...(ratingInfo !== null ? [
            { id: 'like', icon: liked ? 'thumbs-up' : 'thumbs-up-outline', label: t(liked ? 'RATING_UNLIKE' : 'RATING_LIKE'), on: liked, disabled, pending, onClick: onLiked },
            { id: 'love', icon: loved ? 'heart' : 'heart-outline', label: t(loved ? 'RATING_UNLOVE' : 'RATING_LOVE'), on: loved, disabled, pending, onClick: onLoved },
        ] : []),
        ...(onShare !== null ? [{ id: 'share', icon: 'share', label: t('CTX_SHARE'), onClick: onShare }] : []),
    ], [t, trailerHref, inLibrary, onToggleLibrary, watched, onToggleWatched, ratingInfo, disabled, pending, liked, loved, onLiked, onLoved, onShare]);
};

export type { DeckKey };
export default useDeckKeys;
