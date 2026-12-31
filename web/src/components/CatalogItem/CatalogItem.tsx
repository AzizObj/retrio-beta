// Copyright (C) 2026 The Noir Authors

import React, { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAboutTitle } from 'stremio/components/TitleWindow';
import MetaItem from 'stremio/components/MetaItem';
import { useName, usePosters } from 'stremio/common/Films';
import getMetaDetailsHref from 'stremio/common/getMetaDetailsHref';
import { useNavigateWithOrigin } from 'stremio-router';

type Props = Omit<React.ComponentProps<typeof MetaItem>, 'name' | 'posters' | 'options' | 'onOption'> & {
    catalogItem: MetaItemPreviewCatalogsWithExtra,
};

// A title of a list, the same on Home, in Discover and in Search: what it is, and what the right button of the mouse offers.
const CatalogItem = memo(({ catalogItem, caption, ...props }: Props) => {
    const { t } = useTranslation();
    const { navigateWithOrigin } = useNavigateWithOrigin();
    const { years, trailer, toggleLibrary } = useAboutTitle(catalogItem);
    const name = useName(catalogItem);
    const posters = usePosters(catalogItem, catalogItem.poster);
    const details = getMetaDetailsHref(catalogItem.deepLinks);
    const options = [
        ...(details ? [{ label: t('LIBRARY_DETAILS'), value: 'details' }] : []),
        { label: t(catalogItem.inLibrary ? 'REMOVE_FROM_LIB' : 'ADD_TO_LIB'), value: 'library' },
        ...(trailer ? [{ label: t('TRAILER'), value: 'trailer' }] : []),
    ];

    const onOption = (value: string) => {
        if (value === 'details' && details) navigateWithOrigin(details);
        else if (value === 'trailer' && trailer) navigateWithOrigin(trailer.href);
        else if (value === 'library') toggleLibrary();
    };

    return (
        // A row gives the whole title along, with its first name in it, so what the person reads comes after that.
        <MetaItem
            posterShape={catalogItem.posterShape}
            deepLinks={catalogItem.deepLinks}
            watched={catalogItem.watched}
            {...props}
            name={name}
            caption={caption ?? years}
            posters={posters}
            options={options}
            onOption={onOption}
        />
    );
});

CatalogItem.displayName = 'CatalogItem';

export default CatalogItem;
