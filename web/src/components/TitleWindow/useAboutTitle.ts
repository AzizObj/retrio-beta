// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useCore } from 'stremio/core';
import { useNavigateWithOrigin } from 'stremio-router';
import { formatRuntime, formatYears } from 'stremio/common/format';
import getMetaDetailsHref from 'stremio/common/getMetaDetailsHref';
import useMetaLinks from 'stremio/common/useMetaLinks';

const GENRES = 'Genres';
const SHOWN_GENRES = 2;

// The facts of a title in one line, and what its keys do.
const useAboutTitle = (item: MetaItemPreviewCatalogsWithExtra) => {
    const { t } = useTranslation();
    const core = useCore();
    const { navigateWithOrigin } = useNavigateWithOrigin();
    const { groups, imdb } = useMetaLinks(item.links);

    const follow = (href: string) => ({
        href,
        onClick: (event: React.MouseEvent) => {
            if (event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
                event.preventDefault();
                navigateWithOrigin(href);
            }
        },
    });
    const href = getMetaDetailsHref(item.deepLinks) ?? item.deepLinks.player;
    const trailer = item.trailerStreams?.[0]?.deepLinks.player;

    return {
        years: formatYears(item.releaseInfo, item.released),
        length: formatRuntime(item.runtime, t),
        genres: (groups.find(({ category }) => category === GENRES)?.links ?? [])
            .slice(0, SHOWN_GENRES)
            .map(({ label }) => t(label))
            .join(t('LIST_COMMA')),
        imdb,
        open: href ? follow(href) : null,
        trailer: trailer ? follow(trailer) : null,
        toggleLibrary: () => core.transport.dispatch({
            action: 'Ctx',
            args: item.inLibrary ?
                { action: 'RemoveFromLibrary', args: item.id } :
                { action: 'AddToLibrary', args: item }
        }),
    };
};

export default useAboutTitle;
