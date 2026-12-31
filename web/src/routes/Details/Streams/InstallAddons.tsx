// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useProfile } from 'stremio/common';
import PanelKey from './PanelKey';

type Props = {
    className?: string,
    video: Video | null,
    // There is not one add-on that knows sources.
    isNeeded?: boolean,
};

const InstallAddons = ({ className, video, isNeeded = false }: Props) => {
    const { t } = useTranslation();
    const { auth } = useProfile();

    if (!isNeeded && auth !== null && (auth.user?.isNewUser !== true || video?.upcoming)) {
        return null;
    }

    return <PanelKey className={className} icon={'addons'} label={t('ADDON_CATALOGUE_MORE')} href={'#/addons'} />;
};

export default InstallAddons;
