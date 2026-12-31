// Copyright (C) 2026 The Noir Authors

import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigateWithOrigin } from 'stremio-router';
import { useCore } from 'stremio/core';
import { finishPlaces, forgetTitle } from 'stremio/common/WatchProgress';

type Title = {
    id: string,
    watched?: boolean,
    removable?: boolean,
    // There is a place to forget.
    started?: boolean,
    playHref?: string | null,
    detailsHref?: string | null,
};

// What the menu of a library item offers, and what each of its lines does.
const useLibItemMenu = ({ id, watched, removable, started, playHref, detailsHref }: Title) => {
    const { t } = useTranslation();
    const core = useCore();
    const { navigateWithOrigin } = useNavigateWithOrigin();

    const options = useMemo(() => {
        const known = typeof id === 'string';
        return [
            { label: 'LIBRARY_PLAY', value: 'play', offered: typeof playHref === 'string' },
            { label: 'LIBRARY_DETAILS', value: 'details', offered: typeof detailsHref === 'string' },
            { label: 'CARD_STOP_WATCHING', value: 'dismiss', offered: known && started },
            { label: watched ? 'CTX_MARK_UNWATCHED' : 'CTX_MARK_WATCHED', value: 'watched', offered: known && watched !== undefined && typeof detailsHref === 'string' },
            { label: 'LIBRARY_REMOVE', value: 'remove', offered: known && removable },
        ].filter(({ offered }) => offered).map(({ label, value }) => ({ label: t(label), value }));
    }, [id, watched, removable, started, playHref, detailsHref, t]);

    const onSelect = useCallback((value: string) => {
        const tell = (action: string, args: unknown) => core.transport.dispatch({ action: 'Ctx', args: { action, args } });

        switch (value) {
            case 'play':
                if (typeof playHref === 'string') navigateWithOrigin(playHref);
                break;
            case 'details':
                if (typeof detailsHref === 'string') navigateWithOrigin(detailsHref);
                break;
            case 'watched':
                tell('LibraryItemMarkAsWatched', { id, is_watched: !watched });
                if (!watched) finishPlaces(id);
                break;
            case 'dismiss':
                tell('RewindLibraryItem', id);
                forgetTitle(id);
                tell('DismissNotificationItem', id);
                break;
            case 'remove':
                tell('RemoveFromLibrary', id);
                forgetTitle(id);
                break;
        }
    }, [core.transport, id, watched, playHref, detailsHref, navigateWithOrigin]);

    return { options, onSelect };
};

export default useLibItemMenu;
