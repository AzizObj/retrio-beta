// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { refreshDownloads } from 'stremio/common/Downloads';
import Moment from 'stremio/components/Moment';

// The page when nothing keeps films on this computer: the engine is starting, or it is another one.
const Closed = () => {
    const { t } = useTranslation();
    return <Moment art={'line'} title={t('DOWNLOADS_CLOSED')} text={t('DOWNLOADS_CLOSED_TEXT')} action={{ label: t('RELOAD'), onClick: refreshDownloads, isMain: true }} />;
};

export default Closed;
